import assert from "node:assert/strict";
import test from "node:test";
import {
  approvalDecisionResponseSchema,
  chatHttpOutcomeSchema,
  normalizeApiBaseUrl,
  persistedRequestResponseSchema,
  themeModeSchema,
  traceEventSchema,
} from "./api.ts";

test("normalizeApiBaseUrl trims whitespace, strips trailing slashes, and rejects non-HTTP protocols", () => {
  assert.equal(normalizeApiBaseUrl("  http://localhost:3000/  "), "http://localhost:3000");
  assert.equal(
    normalizeApiBaseUrl("https://ops.example.com/api///"),
    "https://ops.example.com/api",
  );
  assert.throws(() => normalizeApiBaseUrl(""), /URL/i);
  assert.throws(() => normalizeApiBaseUrl("ftp://localhost:3000"), /http/i);
  assert.throws(() => normalizeApiBaseUrl("not-a-valid-url"), /URL/i);
});

test("themeModeSchema accepts system, light, and dark only", () => {
  assert.equal(themeModeSchema.parse("system"), "system");
  assert.equal(themeModeSchema.parse("dark"), "dark");
  assert.equal(themeModeSchema.parse("light"), "light");
  assert.throws(() => themeModeSchema.parse("neon"));
});

test("traceEventSchema validates all 10 discriminated TraceEvent variants and rejects malformed payloads", () => {
  const events = [
    {
      sequence: 1,
      node: "context",
      type: "context",
      contextBreakdown: {
        instructions: 100,
        memories: 24,
        history: 50,
        userMessage: 15,
      },
    },
    {
      sequence: 2,
      node: "router",
      type: "route",
      route: "react",
      source: "automatic",
      reason: "Consulta operacional direta.",
    },
    {
      sequence: 3,
      node: "react",
      type: "fallback",
      fromModel: "openai/gpt-4o",
      toModel: "openai/gpt-4o-mini",
      reason: "HTTP 503 no modelo primário",
    },
    {
      sequence: 4,
      node: "react",
      type: "thought",
      content: "Vou consultar os alertas ativos.",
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
      type: "action",
      action: {
        tool: "list_alerts",
        args: { status: "firing" },
      },
    },
    {
      sequence: 7,
      node: "react",
      type: "observation",
      observation: {
        tool: "list_alerts",
        result: '[{"id":1,"service":"checkout"}]',
      },
    },
    {
      sequence: 8,
      node: "reflect:react",
      type: "critique",
      content: "approved=true; feedback=Resposta sustentada pelas observações.",
    },
    {
      sequence: 9,
      node: "context",
      type: "summarize",
      messageCount: 8,
    },
    {
      sequence: 10,
      node: "response",
      type: "answer",
      content: "Há 1 alerta ativo em checkout.",
    },
  ];

  const parsed = events.map((event) => traceEventSchema.parse(event));
  assert.equal(parsed.length, 10);
  assert.throws(() =>
    traceEventSchema.parse({
      sequence: 0,
      node: "react",
      type: "thought",
      content: "Sequência inválida",
    }),
  );
  assert.throws(() =>
    traceEventSchema.parse({
      sequence: 1,
      node: "invalid-node",
      type: "thought",
      content: "Nó desconhecido",
    }),
  );
});

test("chatHttpOutcomeSchema validates 200 completed and 202 pending_approval payloads", () => {
  const completed = chatHttpOutcomeSchema.parse({
    httpStatus: 200,
    payload: {
      requestId: "req-1",
      conversationId: "conv-1",
      answer: "Tudo normal nos serviços.",
      metrics: {
        llmCalls: 1,
        latencySeconds: 0.42,
        historyMessages: 0,
        promptTokens: 120,
        modelUsed: "openai/gpt-4o-mini:free",
        contextBreakdown: {
          instructions: 80,
          memories: 0,
          history: 0,
          userMessage: 12,
        },
      },
    },
  });
  assert.equal(completed.httpStatus, 200);

  const pending = chatHttpOutcomeSchema.parse({
    httpStatus: 202,
    payload: {
      status: "pending_approval",
      approvalId: "appr-1",
      requestId: "req-2",
      conversationId: "conv-1",
      action: {
        tool: "open_incident",
        summary: "Abrir incidente SEV1 em checkout",
        args: { service: "checkout", severity: "sev1", title: "Timeout" },
      },
    },
  });
  assert.equal(pending.httpStatus, 202);
  assert.equal(pending.payload.approvalId, "appr-1");
});

test("approvalDecisionResponseSchema and persistedRequestResponseSchema validate decision and GET /requests/:id contracts", () => {
  const approved = approvalDecisionResponseSchema.parse({
    status: "approved",
    approvalId: "appr-1",
    requestId: "req-2",
    conversationId: "conv-1",
    answer: "Incidente #4 aberto com sucesso.",
    metrics: {
      llmCalls: 2,
      latencySeconds: 0.75,
      historyMessages: 1,
      promptTokens: null,
      modelUsed: null,
      contextBreakdown: {
        instructions: 80,
        memories: 0,
        history: 10,
        userMessage: 15,
      },
    },
  });
  assert.equal(approved.status, "approved");

  const traceRecord = persistedRequestResponseSchema.parse({
    requestId: "req-1",
    conversationId: "conv-1",
    userId: "operator-war-room",
    route: "react",
    status: "ok",
    createdAt: "2026-12-18T00:15:00.000Z",
    metrics: {
      llmCalls: 1,
      latencySeconds: 0.42,
      historyMessages: 0,
      promptTokens: 120,
      modelUsed: "openai/gpt-4o-mini",
      contextBreakdown: {
        instructions: 80,
        memories: 0,
        history: 0,
        userMessage: 12,
      },
    },
    trace: [
      {
        sequence: 1,
        node: "response",
        type: "answer",
        content: "Concluído.",
      },
    ],
  });
  assert.equal(traceRecord.trace.length, 1);
});
