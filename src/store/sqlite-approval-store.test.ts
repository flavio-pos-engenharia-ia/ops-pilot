import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { MemoryApprovalStore, type PendingApprovalRecord } from "./approval-store.js";
import { SqliteApprovalStore } from "./sqlite-approval-store.js";

function samplePendingApproval(
  overrides: Partial<PendingApprovalRecord> = {},
): PendingApprovalRecord {
  return {
    approvalId: "appr-1",
    requestId: "req-1",
    conversationId: "conv-1",
    userId: "operator-war-room",
    route: "react",
    tool: "open_incident",
    args: {
      service: "checkout",
      severity: "sev1",
      title: "Fila de pagamentos travada",
    },
    summary: "Abrir incidente SEV1 no serviço 'checkout': Fila de pagamentos travada",
    status: "pending",
    traceBeforeApproval: [
      {
        sequence: 1,
        node: "router",
        type: "route",
        route: "react",
        source: "automatic",
        reason: "Abertura de incidente operacional.",
      },
      {
        sequence: 2,
        node: "react",
        type: "action",
        action: {
          tool: "open_incident",
          args: {
            service: "checkout",
            severity: "sev1",
            title: "Fila de pagamentos travada",
          },
        },
      },
    ],
    metricsBeforeApproval: {
      llmCalls: 2,
      latencyMs: 320,
      historyMessages: 0,
      promptTokens: 180,
      modelUsed: "openai/gpt-4o-mini",
      contextBreakdown: {
        instructions: 80,
        memories: 0,
        history: 0,
        userMessage: 20,
      },
    },
    createdAt: "2026-12-18T00:10:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

test("MemoryApprovalStore saves pending records and allows a single status transition", async () => {
  const store = new MemoryApprovalStore();
  await store.save(samplePendingApproval());

  const loaded = await store.getById("appr-1");
  assert.ok(loaded);
  assert.equal(loaded.status, "pending");
  assert.equal(loaded.tool, "open_incident");

  const resolved = await store.resolve(
    "appr-1",
    "approved",
    "2026-12-18T00:11:00.000Z",
  );
  assert.equal(resolved, true);

  const duplicate = await store.resolve(
    "appr-1",
    "denied",
    "2026-12-18T00:12:00.000Z",
  );
  assert.equal(duplicate, false);

  const after = await store.getById("appr-1");
  assert.equal(after?.status, "approved");
  assert.equal(after?.decidedAt, "2026-12-18T00:11:00.000Z");
});

test("SqliteApprovalStore persists pending approvals across restarts and enforces atomic single resolution", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "opspilot-approvals-"));
  const dbPath = join(tempDir, "approvals.db");

  try {
    const first = new SqliteApprovalStore(dbPath);
    try {
      await first.save(samplePendingApproval());
    } finally {
      first.close();
    }

    const second = new SqliteApprovalStore(dbPath);
    try {
      const loaded = await second.getById("appr-1");
      assert.ok(loaded);
      assert.equal(loaded.status, "pending");
      assert.deepEqual(loaded.args, {
        service: "checkout",
        severity: "sev1",
        title: "Fila de pagamentos travada",
      });
      assert.equal(loaded.traceBeforeApproval.length, 2);

      const denied = await second.resolve(
        "appr-1",
        "denied",
        "2026-12-18T00:15:00.000Z",
      );
      assert.equal(denied, true);

      const secondAttempt = await second.resolve(
        "appr-1",
        "approved",
        "2026-12-18T00:16:00.000Z",
      );
      assert.equal(secondAttempt, false);

      const updated = await second.getById("appr-1");
      assert.equal(updated?.status, "denied");
      assert.equal(updated?.decidedAt, "2026-12-18T00:15:00.000Z");
    } finally {
      second.close();
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
