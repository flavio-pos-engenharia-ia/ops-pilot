import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TraceEvent } from "../agents/types.js";
import type { PersistedRequestRecord } from "./request-trace-store.js";
import { SqliteRequestTraceStore } from "./sqlite-request-trace-store.js";

function allVariantTraceEvents(): TraceEvent[] {
  return [
    {
      sequence: 1,
      node: "context",
      type: "summarize",
      messageCount: 8,
    },
    {
      sequence: 2,
      node: "context",
      type: "context",
      contextBreakdown: {
        instructions: 33,
        memories: 4,
        history: 12,
        userMessage: 7,
      },
    },
    {
      sequence: 3,
      node: "router",
      type: "fallback",
      fromModel: "openai/gpt-4o-mini",
      toModel: "anthropic/claude-3.5-haiku",
      reason: "Falha no modelo primário após novas tentativas; modelo reserva acionado.",
    },
    {
      sequence: 4,
      node: "router",
      type: "route",
      route: "reflect:react",
      reason: "Diagnóstico exige revisão.",
      source: "automatic",
    },
    {
      sequence: 5,
      node: "plan-and-execute",
      type: "plan",
      steps: ["Listar alertas", "Consultar runbook"],
    },
    {
      sequence: 6,
      node: "react",
      type: "thought",
      content: "Selecionando ferramenta de alertas.\nLinha 2 com \"aspas\".",
    },
    {
      sequence: 7,
      node: "react",
      type: "action",
      action: {
        tool: "list_alerts",
        args: { status: "firing", nested: { limit: 5 } },
      },
    },
    {
      sequence: 8,
      node: "react",
      type: "observation",
      observation: {
        tool: "list_alerts",
        result: "[{\"id\":1,\"severity\":\"critical\"}]",
      },
    },
    {
      sequence: 9,
      node: "reflect:react",
      type: "critique",
      content: "A resposta cobre todos os alertas observados.",
    },
    {
      sequence: 10,
      node: "response",
      type: "answer",
      content: "Alerta crítico ativo no serviço payments.",
    },
  ];
}

test("SqliteRequestTraceStore persists all 10 TraceEvent variants, preserves null vs zero metrics, and survives reopen", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opspilot-request-trace-"));
  const databasePath = join(directory, "traces.db");
  let store = new SqliteRequestTraceStore(databasePath);

  try {
    const events = allVariantTraceEvents();
    const recordA: PersistedRequestRecord = {
      requestId: "req-full-variants",
      conversationId: "conv-1",
      userId: "operator-1",
      route: "reflect:react",
      status: "ok",
      createdAt: "2026-12-17T05:00:00.000Z",
      metrics: {
        llmCalls: 4,
        latencyMs: 1234.5,
        historyMessages: 0,
        promptTokens: 0,
        modelUsed: "anthropic/claude-3.5-haiku",
        contextBreakdown: {
          instructions: 33,
          memories: 4,
          history: 0,
          userMessage: 7,
        },
      },
      trace: [events[4]!, events[0]!, events[9]!, ...events.slice(1, 4), ...events.slice(5, 9)],
    };

    const recordB: PersistedRequestRecord = {
      requestId: "req-nullable-metrics",
      conversationId: "conv-2",
      userId: "operator-2",
      route: "react",
      status: "ok",
      createdAt: "2026-12-17T05:01:00.000Z",
      metrics: {
        llmCalls: 1,
        latencyMs: 42,
        historyMessages: 2,
        promptTokens: null,
        modelUsed: null,
        contextBreakdown: {
          instructions: 10,
          memories: 0,
          history: 5,
          userMessage: 3,
        },
      },
      trace: [
        {
          sequence: 1,
          node: "response",
          type: "answer",
          content: "Resposta simples.",
        },
      ],
    };

    await store.save(recordA);
    await store.save(recordB);
    store.close();

    store = new SqliteRequestTraceStore(databasePath);

    const loadedA = await store.getById("req-full-variants");
    assert.deepEqual(loadedA, {
      ...recordA,
      trace: events,
    });

    const loadedB = await store.getById("req-nullable-metrics");
    assert.deepEqual(loadedB, recordB);
    assert.equal(loadedB?.metrics.promptTokens, null);
    assert.equal(loadedB?.metrics.modelUsed, null);
    assert.equal(await store.getById("req-missing"), null);
  } finally {
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("SqliteRequestTraceStore rolls back atomically on trace event failure and enforces SQL schema constraints", async (t) => {
  const store = new SqliteRequestTraceStore(":memory:");
  t.after(() => store.close());

  const duplicateSequenceRecord = {
    requestId: "req-atomic-rollback",
    conversationId: "conv-1",
    userId: "user-1",
    route: "react" as const,
    status: "ok" as const,
    createdAt: "2026-12-17T05:02:00.000Z",
    metrics: {
      llmCalls: 1,
      latencyMs: 10,
      historyMessages: 0,
      promptTokens: 20,
      modelUsed: "primary/model",
      contextBreakdown: {
        instructions: 10,
        memories: 0,
        history: 0,
        userMessage: 4,
      },
    },
    trace: [
      { sequence: 1, node: "context" as const, type: "summarize" as const, messageCount: 8 },
      { sequence: 1, node: "response" as const, type: "answer" as const, content: "duplicate sequence" },
    ],
  };

  await assert.rejects(store.save(duplicateSequenceRecord));
  assert.equal(await store.getById("req-atomic-rollback"), null);
  const requestCount = store._db
    .prepare("SELECT COUNT(*) AS total FROM requests WHERE id = ?")
    .get("req-atomic-rollback") as { total: number };
  const eventCount = store._db
    .prepare("SELECT COUNT(*) AS total FROM trace_events WHERE request_id = ?")
    .get("req-atomic-rollback") as { total: number };
  assert.equal(Number(requestCount.total), 0);
  assert.equal(Number(eventCount.total), 0);

  // Foreign key and CHECK constraint enforcement
  assert.throws(() => {
    store._db
      .prepare(
        "INSERT INTO trace_events (request_id, sequence, node, type, payload) VALUES (?, ?, ?, ?, ?)",
      )
      .run("nonexistent-request", 1, "react", "answer", '{"content":"orphan"}');
  });

  await store.save({
    ...duplicateSequenceRecord,
    requestId: "req-valid",
    trace: [{ sequence: 1, node: "response", type: "answer", content: "ok" }],
  });

  assert.throws(() => {
    store._db
      .prepare(
        "INSERT INTO trace_events (request_id, sequence, node, type, payload) VALUES (?, ?, ?, ?, ?)",
      )
      .run("req-valid", 2, "react", "answer", "not-json");
  });

  assert.throws(() => {
    store._db
      .prepare(
        "INSERT INTO trace_events (request_id, sequence, node, type, payload) VALUES (?, ?, ?, ?, ?)",
      )
      .run("req-valid", 2, "react", "unknown-type", "{}");
  });
});

test("SqliteRequestTraceStore migrates legacy status='ok'-only tables, stores error records, and filters listSince", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opspilot-request-migrate-"));
  const databasePath = join(directory, "legacy.db");
  const { DatabaseSync } = await import("node:sqlite");

  try {
    // Seed a legacy v1 schema with status IN ('ok') and route NOT NULL
    const legacyDb = new DatabaseSync(databasePath);
    legacyDb.exec("PRAGMA foreign_keys = ON");
    legacyDb.exec(`
      CREATE TABLE requests (
        id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
        conversation_id TEXT NOT NULL CHECK (length(trim(conversation_id)) > 0),
        user_id TEXT NOT NULL CHECK (length(trim(user_id)) > 0),
        route TEXT NOT NULL CHECK (route IN ('react', 'plan-and-execute', 'reflect:react')),
        status TEXT NOT NULL CHECK (status IN ('ok')),
        created_at TEXT NOT NULL CHECK (length(trim(created_at)) > 0),
        llm_calls INTEGER NOT NULL CHECK (llm_calls >= 0),
        latency_ms REAL NOT NULL CHECK (latency_ms >= 0),
        history_messages INTEGER NOT NULL CHECK (history_messages >= 0),
        prompt_tokens INTEGER CHECK (prompt_tokens IS NULL OR prompt_tokens >= 0),
        model_used TEXT CHECK (model_used IS NULL OR length(trim(model_used)) > 0),
        context_instructions INTEGER NOT NULL CHECK (context_instructions >= 0),
        context_memories INTEGER NOT NULL CHECK (context_memories >= 0),
        context_history INTEGER NOT NULL CHECK (context_history >= 0),
        context_user_message INTEGER NOT NULL CHECK (context_user_message >= 0)
      );
      CREATE TABLE trace_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
        sequence INTEGER NOT NULL CHECK (sequence >= 1),
        node TEXT NOT NULL CHECK (length(trim(node)) > 0),
        type TEXT NOT NULL,
        payload TEXT NOT NULL,
        UNIQUE (request_id, sequence)
      );
    `);
    legacyDb
      .prepare(
        `INSERT INTO requests VALUES (
          'req-old', 'conv-old', 'user-old', 'react', 'ok', '2026-12-15T00:00:00.000Z',
          1, 100, 0, 50, 'openai/gpt-4o-mini', 10, 0, 0, 5
        )`,
      )
      .run();
    legacyDb
      .prepare(
        `INSERT INTO trace_events (request_id, sequence, node, type, payload)
         VALUES ('req-old', 1, 'response', 'answer', '{"content":"preserved"}')`,
      )
      .run();
    legacyDb.close();

    const store = new SqliteRequestTraceStore(databasePath);
    try {
      const preserved = await store.getById("req-old");
      assert.equal(preserved?.trace[0]?.type, "answer");

      await store.save({
        requestId: "req-recent-ok",
        conversationId: "conv-1",
        userId: "user-1",
        route: "plan-and-execute",
        status: "ok",
        createdAt: "2026-12-17T01:00:00.000Z",
        metrics: {
          llmCalls: 3,
          latencyMs: 420,
          historyMessages: 2,
          promptTokens: 210,
          modelUsed: "google/gemma-3-27b-it:free",
          contextBreakdown: {
            instructions: 33,
            memories: 0,
            history: 12,
            userMessage: 8,
          },
        },
        trace: [
          { sequence: 1, node: "response", type: "answer", content: "ok" },
        ],
      });

      await store.save({
        requestId: "req-recent-err",
        conversationId: "conv-1",
        userId: "user-1",
        route: null,
        status: "error",
        createdAt: "2026-12-17T02:00:00.000Z",
        metrics: {
          llmCalls: 0,
          latencyMs: 85,
          historyMessages: 2,
          promptTokens: null,
          modelUsed: null,
          contextBreakdown: {
            instructions: 0,
            memories: 0,
            history: 0,
            userMessage: 0,
          },
        },
        trace: [],
      });

      const windowRows = await store.listSince("2026-12-16T05:00:00.000Z");

      assert.deepEqual(
        windowRows.map((row) => [row.requestId, row.status, row.route]),
        [
          ["req-recent-ok", "ok", "plan-and-execute"],
          ["req-recent-err", "error", null],
        ],
      );
    } finally {
      store.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
