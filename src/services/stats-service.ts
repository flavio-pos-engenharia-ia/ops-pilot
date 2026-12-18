import { z } from "zod";
import type {
  PersistedRequestSummary,
  RequestTraceStore,
} from "../store/request-trace-store.js";
import { RequestTracePersistenceError } from "./domain-errors.js";

const UNIT_MS: Record<string, number> = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

const MAX_SINCE_DURATION_MS = 3_650 * 86_400_000;
const SINCE_PATTERN = /^([1-9]\d*)(s|m|h|d)$/i;

export const sinceWindowSchema = z
  .string()
  .trim()
  .refine(
    (value) => {
      const match = SINCE_PATTERN.exec(value);
      if (!match) {
        return false;
      }
      const amount = Number(match[1]);
      const unit = match[2]!.toLowerCase();
      const durationMs = amount * (UNIT_MS[unit] ?? 0);
      return (
        Number.isSafeInteger(durationMs) &&
        durationMs > 0 &&
        durationMs <= MAX_SINCE_DURATION_MS
      );
    },
    {
      message:
        "Invalid 'since' window: expected positive duration ending in s, m, h, or d (e.g. '24h')",
    },
  )
  .transform((value) => {
    const match = SINCE_PATTERN.exec(value)!;
    return `${match[1]}${match[2]!.toLowerCase()}`;
  });

export function parseSinceDurationMs(since: string): number {
  const normalized = sinceWindowSchema.parse(since);
  const match = SINCE_PATTERN.exec(normalized)!;
  return Number(match[1]) * UNIT_MS[match[2]!.toLowerCase()]!;
}

export interface ModelPricingConfig {
  ratesUsdPerMillionTokens?: Readonly<Record<string, number>>;
  defaultUsdPerMillionTokens?: number;
}

const DEFAULT_INPUT_RATES_USD_PER_1M_TOKENS: Readonly<Record<string, number>> = {
  "openai/gpt-4o-mini": 0.15,
  "openai/gpt-4o": 2.5,
  "openai/gpt-4.1-mini": 0.4,
  "openai/gpt-4.1-nano": 0.1,
  "anthropic/claude-3.5-haiku": 0.8,
  "anthropic/claude-3-5-haiku": 0.8,
  "anthropic/claude-3.5-sonnet": 3.0,
  "anthropic/claude-3.7-sonnet": 3.0,
  "google/gemini-2.0-flash-001": 0.1,
  "google/gemini-2.0-flash": 0.1,
  "google/gemini-2.5-flash": 0.15,
  "deepseek/deepseek-chat": 0.27,
};

const DEFAULT_FALLBACK_USD_PER_1M_TOKENS = 0.15;

export function isFreeModel(modelUsed: string | null): boolean {
  if (modelUsed === null) {
    return true;
  }
  const normalized = modelUsed.trim().toLowerCase();
  return (
    normalized.length === 0 ||
    normalized === "free" ||
    normalized === "openrouter/free" ||
    normalized.endsWith(":free")
  );
}

export function estimateRequestCost(
  modelUsed: string | null,
  promptTokens: number | null,
  pricing: ModelPricingConfig = {},
): number {
  if (promptTokens === null || promptTokens <= 0 || isFreeModel(modelUsed)) {
    return 0;
  }

  const normalizedModel = modelUsed!.trim().toLowerCase();
  const rates =
    pricing.ratesUsdPerMillionTokens ?? DEFAULT_INPUT_RATES_USD_PER_1M_TOKENS;
  const fallbackRate =
    pricing.defaultUsdPerMillionTokens ?? DEFAULT_FALLBACK_USD_PER_1M_TOKENS;
  const rate = rates[normalizedModel] ?? fallbackRate;
  return (promptTokens / 1_000_000) * rate;
}

export interface LatencyPercentiles {
  p50: number | null;
  p95: number | null;
}

function nearestRankPercentile(
  sortedAscending: readonly number[],
  percentile: number,
): number {
  const rankIndex = Math.min(
    sortedAscending.length - 1,
    Math.max(0, Math.ceil((percentile / 100) * sortedAscending.length) - 1),
  );
  return Number(sortedAscending[rankIndex]!.toFixed(3));
}

export function computeLatencyPercentiles(
  latenciesMs: readonly number[],
): LatencyPercentiles {
  if (latenciesMs.length === 0) {
    return { p50: null, p95: null };
  }

  const sorted = [...latenciesMs].sort((left, right) => left - right);
  return {
    p50: nearestRankPercentile(sorted, 50),
    p95: nearestRankPercentile(sorted, 95),
  };
}

export interface RequestStatsBucket {
  total: number;
  errors: number;
  tokens: number;
  cost: number;
  latencyMs: LatencyPercentiles;
}

export interface RequestStatsReport extends RequestStatsBucket {
  since: string;
  byRoute: Record<string, RequestStatsBucket>;
  byModel: Record<string, RequestStatsBucket>;
}

function buildBucket(
  records: readonly PersistedRequestSummary[],
  pricing: ModelPricingConfig,
): RequestStatsBucket {
  let errors = 0;
  let tokens = 0;
  let rawCost = 0;
  const latencies: number[] = [];

  for (const record of records) {
    if (record.status === "error") {
      errors += 1;
    }
    if (record.metrics.promptTokens !== null) {
      tokens += record.metrics.promptTokens;
    }
    rawCost += estimateRequestCost(
      record.metrics.modelUsed,
      record.metrics.promptTokens,
      pricing,
    );
    latencies.push(record.metrics.latencyMs);
  }

  return {
    total: records.length,
    errors,
    tokens,
    cost: rawCost === 0 ? 0 : Number(rawCost.toFixed(6)),
    latencyMs: computeLatencyPercentiles(latencies),
  };
}

export function aggregateRequestStats(
  since: string,
  records: readonly PersistedRequestSummary[],
  pricing: ModelPricingConfig = {},
): RequestStatsReport {
  const byRouteGroups = new Map<string, PersistedRequestSummary[]>();
  const byModelGroups = new Map<string, PersistedRequestSummary[]>();

  for (const record of records) {
    const routeKey = record.route ?? "unknown";
    const routeList = byRouteGroups.get(routeKey);
    if (routeList) {
      routeList.push(record);
    } else {
      byRouteGroups.set(routeKey, [record]);
    }

    const modelKey = record.metrics.modelUsed ?? "unknown";
    const modelList = byModelGroups.get(modelKey);
    if (modelList) {
      modelList.push(record);
    } else {
      byModelGroups.set(modelKey, [record]);
    }
  }

  const byRoute: Record<string, RequestStatsBucket> = {};
  for (const [routeKey, group] of byRouteGroups.entries()) {
    byRoute[routeKey] = buildBucket(group, pricing);
  }

  const byModel: Record<string, RequestStatsBucket> = {};
  for (const [modelKey, group] of byModelGroups.entries()) {
    byModel[modelKey] = buildBucket(group, pricing);
  }

  return {
    since,
    ...buildBucket(records, pricing),
    byRoute,
    byModel,
  };
}

export interface StatsServiceOptions {
  now?: () => Date;
  pricing?: ModelPricingConfig;
}

export class StatsService {
  private readonly now: () => Date;
  private readonly pricing: ModelPricingConfig;

  constructor(
    private readonly requests: RequestTraceStore,
    options: StatsServiceOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.pricing = options.pricing ?? {};
  }

  async getStats(since = "24h"): Promise<RequestStatsReport> {
    const normalizedSince = sinceWindowSchema.parse(since);
    const durationMs = parseSinceDurationMs(normalizedSince);
    const cutoffIso = new Date(
      this.now().getTime() - durationMs,
    ).toISOString();

    let records: PersistedRequestSummary[];
    try {
      records = await this.requests.listSince(cutoffIso);
    } catch (error) {
      throw new RequestTracePersistenceError(error);
    }

    return aggregateRequestStats(normalizedSince, records, this.pricing);
  }
}
