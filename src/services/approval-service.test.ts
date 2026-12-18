import assert from "node:assert/strict";
import test from "node:test";
import { MemoryApprovalStore } from "../store/approval-store.js";
import { SqliteConversationStore } from "../store/sqlite-conversation-store.js";
import { MemoryRequestTraceStore } from "../store/request-trace-store.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";
import { seedMercadinho } from "../store/seed-mercadinho.js";
import {
  ApprovalAlreadyResolvedError,
  ApprovalNotFoundError,
} from "./domain-errors.js";
import { IncidentService } from "./incident-service.js";
import {
  ApprovalService,
  createIncidentMutationExecutor,
} from "./approval-service.js";

test("ApprovalService executes open_incident on approve, persists trace, and blocks duplicate resolution with 409", async () => {
  const opsStore = new SqliteOpsStore(":memory:");
  seedMercadinho(opsStore);
  const incidentService = new IncidentService(opsStore);
  const approvals = new MemoryApprovalStore();
  const conversations = new SqliteConversationStore(":memory:");
  const requests = new MemoryRequestTraceStore();
  const conversationId = await conversations.create();

  await approvals.save({
    approvalId: "appr-100",
    requestId: "req-100",
    conversationId,
    userId: "operator-1",
    route: "react",
    tool: "open_incident",
    args: {
      service: "checkout",
      severity: "sev1",
      title: "Latência crítica no gateway",
    },
    summary: "Abrir incidente SEV1 no serviço 'checkout': Latência crítica no gateway",
    status: "pending",
    traceBeforeApproval: [
      {
        sequence: 1,
        node: "router",
        type: "route",
        route: "react",
        source: "automatic",
        reason: "Abertura de incidente.",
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
            title: "Latência crítica no gateway",
          },
        },
      },
    ],
    metricsBeforeApproval: {
      llmCalls: 2,
      latencyMs: 250,
      historyMessages: 0,
      promptTokens: 150,
      modelUsed: "openai/gpt-4o-mini",
      contextBreakdown: {
        instructions: 80,
        memories: 0,
        history: 0,
        userMessage: 18,
      },
    },
    createdAt: "2026-12-18T00:10:00.000Z",
    decidedAt: null,
  });

  const service = new ApprovalService({
    approvals,
    conversations,
    requests,
    logger: { logTrace: () => {} },
    executeMutation: createIncidentMutationExecutor(incidentService),
    now: () => new Date("2026-12-18T00:11:00.000Z"),
  });

  try {
    const before = await incidentService.listIncidents("open");
    const result = await service.decide({
      approvalId: "appr-100",
      userId: "operator-1",
      decision: "approve",
    });

    assert.equal(result.status, "approved");
    assert.match(result.answer, /incidente/i);

    const after = await incidentService.listIncidents("open");
    assert.equal(after.length, before.length + 1);

    const persistedTrace = await requests.getById("req-100");
    assert.ok(persistedTrace);
    assert.equal(persistedTrace.status, "ok");
    assert.equal(persistedTrace.trace.at(-1)?.type, "answer");

    await assert.rejects(
      () =>
        service.decide({
          approvalId: "appr-100",
          userId: "operator-1",
          decision: "deny",
        }),
      (error: unknown) => error instanceof ApprovalAlreadyResolvedError,
    );
  } finally {
    conversations.close();
    opsStore.close();
  }
});

test("ApprovalService skips mutation on deny and throws ApprovalNotFoundError for unknown IDs", async () => {
  const opsStore = new SqliteOpsStore(":memory:");
  seedMercadinho(opsStore);
  const incidentService = new IncidentService(opsStore);
  const approvals = new MemoryApprovalStore();
  const conversations = new SqliteConversationStore(":memory:");
  const requests = new MemoryRequestTraceStore();
  const conversationId = await conversations.create();

  await approvals.save({
    approvalId: "appr-deny",
    requestId: "req-deny",
    conversationId,
    userId: "operator-1",
    route: "react",
    tool: "open_incident",
    args: {
      service: "checkout",
      severity: "sev2",
      title: "Teste negado",
    },
    summary: "Abrir incidente SEV2 no serviço 'checkout': Teste negado",
    status: "pending",
    traceBeforeApproval: [],
    metricsBeforeApproval: {
      llmCalls: 1,
      latencyMs: 100,
      historyMessages: 0,
      promptTokens: 80,
      modelUsed: "openai/gpt-4o-mini",
      contextBreakdown: {
        instructions: 50,
        memories: 0,
        history: 0,
        userMessage: 10,
      },
    },
    createdAt: "2026-12-18T00:10:00.000Z",
    decidedAt: null,
  });

  const service = new ApprovalService({
    approvals,
    conversations,
    requests,
    logger: { logTrace: () => {} },
    executeMutation: createIncidentMutationExecutor(incidentService),
  });

  try {
    const before = await incidentService.listIncidents("open");
    const denied = await service.decide({
      approvalId: "appr-deny",
      userId: "operator-1",
      decision: "deny",
    });

    assert.equal(denied.status, "denied");
    const after = await incidentService.listIncidents("open");
    assert.equal(after.length, before.length);

    await assert.rejects(
      () =>
        service.decide({
          approvalId: "appr-missing",
          userId: "operator-1",
          decision: "approve",
        }),
      (error: unknown) => error instanceof ApprovalNotFoundError,
    );
  } finally {
    conversations.close();
    opsStore.close();
  }
});
