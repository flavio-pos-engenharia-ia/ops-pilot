import assert from "node:assert/strict";
import test from "node:test";
import {
  MemoryRequestTraceStore,
  type PersistedRequestRecord,
  type RequestTraceStore,
} from "../store/request-trace-store.js";
import { RequestTracePersistenceError } from "./domain-errors.js";
import {
  StatsService,
  computeLatencyPercentiles,
  isFreeModel,
  parseSinceDurationMs,
} from "./stats-service.js";

function makeRecord(
  overrides: Partial<PersistedRequestRecord> & {
    requestId: string;
    createdAt: string;
  },
): PersistedRequestRecord {
  return {
    requestId: overrides.requestId,
    conversationId: overrides.conversationId ?? "conv-stats",
    userId: overrides.userId ?? "operator-1",
    route: "route" in overrides ? (overrides.route ?? null) : "react",
    status: overrides.status ?? "ok",
    createdAt: overrides.createdAt,
    metrics: {
      llmCalls: overrides.metrics?.llmCalls ?? 1,
      latencyMs: overrides.metrics?.latencyMs ?? 100,
      historyMessages: overrides.metrics?.historyMessages ?? 0,
      promptTokens:
        overrides.metrics !== undefined && "promptTokens" in overrides.metrics
          ? overrides.metrics.promptTokens
          : 1_000,
      modelUsed:
        overrides.metrics !== undefined && "modelUsed" in overrides.metrics
          ? overrides.metrics.modelUsed
          : "meta-llama/llama-3.3-70b-instruct:free",
      contextBreakdown: overrides.metrics?.contextBreakdown ?? {
        instructions: 10,
        memories: 0,
        history: 0,
        userMessage: 5,
      },
    },
    trace: overrides.trace ?? [],
  };
}

test("parseSinceDurationMs, isFreeModel, and computeLatencyPercentiles follow exact operational rules", () => {
  assert.equal(parseSinceDurationMs("30s"), 30_000);
  assert.equal(parseSinceDurationMs("15m"), 900_000);
  assert.equal(parseSinceDurationMs("24h"), 86_400_000);
  assert.equal(parseSinceDurationMs("7d"), 604_800_000);
  assert.throws(() => parseSinceDurationMs("0h"));
  assert.throws(() => parseSinceDurationMs("-5m"));
  assert.throws(() => parseSinceDurationMs("invalid"));

  assert.equal(isFreeModel("meta-llama/llama-3.3-70b-instruct:free"), true);
  assert.equal(isFreeModel("google/gemma-3-27b-it:FREE"), true);
  assert.equal(isFreeModel("free"), true);
  assert.equal(isFreeModel(null), true);
  assert.equal(isFreeModel("openai/gpt-4o-mini"), false);

  assert.deepEqual(computeLatencyPercentiles([]), { p50: null, p95: null });
  assert.deepEqual(computeLatencyPercentiles([42]), { p50: 42, p95: 42 });
  assert.deepEqual(
    computeLatencyPercentiles([200, 10, 50, 100, 30, 80, 90, 40, 60, 70, 20, 110, 120, 130, 140, 150, 160, 170, 180, 190]),
    { p50: 100, p95: 190 },
  );
});

test("isFreeModel and StatsService treat openrouter/free alias as zero-cost", async () => {
  assert.equal(isFreeModel("openrouter/free"), true);
  assert.equal(isFreeModel(" OpenRouter/FREE "), true);

  const store = new MemoryRequestTraceStore();
  const fixedNow = new Date("2026-12-17T12:00:00.000Z");
  await store.save(
    makeRecord({
      requestId: "req-openrouter-free",
      createdAt: "2026-12-17T11:55:00.000Z",
      route: "react",
      metrics: {
        llmCalls: 2,
        latencyMs: 180,
        historyMessages: 0,
        promptTokens: 3_433,
        modelUsed: "openrouter/free",
        contextBreakdown: {
          instructions: 10,
          memories: 0,
          history: 0,
          userMessage: 5,
        },
      },
    }),
  );

  const service = new StatsService(store, { now: () => fixedNow });
  const stats = await service.getStats("24h");
  assert.equal(stats.tokens, 3_433);
  assert.equal(stats.cost, 0);
  assert.equal(stats.byModel["openrouter/free"]?.cost, 0);
});

test("StatsService aggregates total, errors, tokens, cost (free=0), p50/p95, byRoute, and byModel within since window", async () => {
  const store = new MemoryRequestTraceStore();
  const fixedNow = new Date("2026-12-17T12:00:00.000Z");

  // Outside 24h window -> excluded
  await store.save(
    makeRecord({
      requestId: "req-old",
      createdAt: "2026-12-16T11:59:59.000Z",
      route: "react",
      metrics: {
        llmCalls: 2,
        latencyMs: 9_999,
        historyMessages: 0,
        promptTokens: 50_000,
        modelUsed: "openai/gpt-4o",
        contextBreakdown: { instructions: 1, memories: 0, history: 0, userMessage: 1 },
      },
    }),
  );

  // Inside 24h window: 2 free requests, 1 paid request, 1 error request with null route/model/tokens
  await store.save(
    makeRecord({
      requestId: "req-1",
      createdAt: "2026-12-16T12:00:00.000Z",
      route: "react",
      metrics: {
        llmCalls: 2,
        latencyMs: 100,
        historyMessages: 0,
        promptTokens: 2_000,
        modelUsed: "meta-llama/llama-3.3-70b-instruct:free",
        contextBreakdown: { instructions: 10, memories: 0, history: 0, userMessage: 5 },
      },
    }),
  );
  await store.save(
    makeRecord({
      requestId: "req-2",
      createdAt: "2026-12-17T10:00:00.000Z",
      route: "react",
      metrics: {
        llmCalls: 2,
        latencyMs: 200,
        historyMessages: 2,
        promptTokens: null,
        modelUsed: "meta-llama/llama-3.3-70b-instruct:free",
        contextBreakdown: { instructions: 10, memories: 0, history: 5, userMessage: 5 },
      },
    }),
  );
  await store.save(
    makeRecord({
      requestId: "req-3",
      createdAt: "2026-12-17T11:30:00.000Z",
      route: "plan-and-execute",
      metrics: {
        llmCalls: 4,
        latencyMs: 500,
        historyMessages: 0,
        promptTokens: 10_000,
        modelUsed: "openai/gpt-4o-mini",
        contextBreakdown: { instructions: 10, memories: 0, history: 0, userMessage: 8 },
      },
    }),
  );
  await store.save(
    makeRecord({
      requestId: "req-4-err",
      createdAt: "2026-12-17T11:45:00.000Z",
      route: null,
      status: "error",
      metrics: {
        llmCalls: 0,
        latencyMs: 50,
        historyMessages: 0,
        promptTokens: null,
        modelUsed: null,
        contextBreakdown: { instructions: 0, memories: 0, history: 0, userMessage: 0 },
      },
    }),
  );

  const service = new StatsService(store, { now: () => fixedNow });
  const stats24h = await service.getStats();

  // Sorted latencies in 24h: [50, 100, 200, 500] -> p50 = 100, p95 = 500
  // Paid cost: 10_000 tokens on openai/gpt-4o-mini ($0.15 / 1M) = 0.0015; free = 0
  assert.deepEqual(stats24h, {
    since: "24h",
    total: 4,
    errors: 1,
    tokens: 12_000,
    cost: 0.0015,
    latencyMs: {
      p50: 100,
      p95: 500,
    },
    byRoute: {
      react: {
        total: 2,
        errors: 0,
        tokens: 2_000,
        cost: 0,
        latencyMs: { p50: 100, p95: 200 },
      },
      "plan-and-execute": {
        total: 1,
        errors: 0,
        tokens: 10_000,
        cost: 0.0015,
        latencyMs: { p50: 500, p95: 500 },
      },
      unknown: {
        total: 1,
        errors: 1,
        tokens: 0,
        cost: 0,
        latencyMs: { p50: 50, p95: 50 },
      },
    },
    byModel: {
      "meta-llama/llama-3.3-70b-instruct:free": {
        total: 2,
        errors: 0,
        tokens: 2_000,
        cost: 0,
        latencyMs: { p50: 100, p95: 200 },
      },
      "openai/gpt-4o-mini": {
        total: 1,
        errors: 0,
        tokens: 10_000,
        cost: 0.0015,
        latencyMs: { p50: 500, p95: 500 },
      },
      unknown: {
        total: 1,
        errors: 1,
        tokens: 0,
        cost: 0,
        latencyMs: { p50: 50, p95: 50 },
      },
    },
  });

  // Narrower 1h window (since 11:00Z): only req-3 and req-4-err
  const stats1h = await service.getStats("1h");
  assert.equal(stats1h.since, "1h");
  assert.equal(stats1h.total, 2);
  assert.equal(stats1h.errors, 1);
  assert.equal(stats1h.tokens, 10_000);
  assert.equal(stats1h.cost, 0.0015);
  assert.deepEqual(stats1h.latencyMs, { p50: 50, p95: 500 });

  // Empty 5m window (since 11:55Z)
  const emptyStats = await service.getStats("5m");
  assert.deepEqual(emptyStats, {
    since: "5m",
    total: 0,
    errors: 0,
    tokens: 0,
    cost: 0,
    latencyMs: { p50: null, p95: null },
    byRoute: {},
    byModel: {},
  });

  // Store failure translates to RequestTracePersistenceError
  const failingStore: RequestTraceStore = {
    async save() {},
    async getById() {
      return null;
    },
    async listSince() {
      throw new Error("sqlite read failure");
    },
  };
  const failingService = new StatsService(failingStore);
  await assert.rejects(
    failingService.getStats("24h"),
    RequestTracePersistenceError,
  );
});
