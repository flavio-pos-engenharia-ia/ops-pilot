import assert from "node:assert/strict";
import test from "node:test";
import {
  MemoryRequestTraceStore,
  type PersistedRequestRecord,
  type RequestTraceStore,
} from "../store/request-trace-store.js";
import {
  RequestNotFoundError,
  RequestTracePersistenceError,
} from "./domain-errors.js";
import { RequestService } from "./request-service.js";

test("RequestService returns persisted request records with trace ordered by sequence", async () => {
  const store = new MemoryRequestTraceStore();
  const record: PersistedRequestRecord = {
    requestId: "req-100",
    conversationId: "conv-100",
    userId: "user-100",
    route: "react",
    status: "ok",
    createdAt: "2026-12-17T05:05:00.000Z",
    metrics: {
      llmCalls: 2,
      latencyMs: 325,
      historyMessages: 1,
      promptTokens: 88,
      modelUsed: "openai/gpt-4o-mini",
      contextBreakdown: {
        instructions: 33,
        memories: 0,
        history: 5,
        userMessage: 6,
      },
    },
    trace: [
      { sequence: 2, node: "response", type: "answer", content: "Tudo normal." },
      {
        sequence: 1,
        node: "context",
        type: "context",
        contextBreakdown: {
          instructions: 33,
          memories: 0,
          history: 5,
          userMessage: 6,
        },
      },
    ],
  };
  await store.save(record);

  const service = new RequestService(store);
  const loaded = await service.getById("req-100");
  assert.equal(loaded.requestId, "req-100");
  assert.deepEqual(
    loaded.trace.map((event) => event.sequence),
    [1, 2],
  );
});

test("RequestService throws RequestNotFoundError when absent and translates store errors to RequestTracePersistenceError", async () => {
  const emptyService = new RequestService(new MemoryRequestTraceStore());
  await assert.rejects(
    emptyService.getById("missing-request"),
    (error: unknown) =>
      error instanceof RequestNotFoundError &&
      error.code === "REQUEST_NOT_FOUND",
  );

  const storeWithErrorRecord = new MemoryRequestTraceStore();
  await storeWithErrorRecord.save({
    requestId: "req-failed-turn",
    conversationId: "conv-err",
    userId: "user-1",
    route: null,
    status: "error",
    createdAt: "2026-12-17T05:06:00.000Z",
    metrics: {
      llmCalls: 0,
      latencyMs: 55,
      historyMessages: 0,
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
  const errorRecordService = new RequestService(storeWithErrorRecord);
  await assert.rejects(
    errorRecordService.getById("req-failed-turn"),
    RequestNotFoundError,
  );

  const failingStore: RequestTraceStore = {
    async save() {
      throw new Error("sqlite disk I/O failure");
    },
    async getById() {
      throw new Error("sqlite corrupt page");
    },
    async listSince() {
      throw new Error("sqlite list failed");
    },
  };
  const failingService = new RequestService(failingStore);
  await assert.rejects(
    failingService.getById("req-any"),
    (error: unknown) =>
      error instanceof RequestTracePersistenceError &&
      error.code === "REQUEST_TRACE_UNAVAILABLE",
  );
});
