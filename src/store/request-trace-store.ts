import { z } from "zod";
import {
  routeName,
  type GraphNode,
  type Route,
  type TraceEvent,
} from "../agents/types.js";
import type { ContextBreakdown } from "../services/chat-service.js";

const nonEmptyTrimmedString = z.string().trim().min(1);
const nonNegativeInt = z.number().int().nonnegative();

export const graphNodeSchema = z.custom<GraphNode>(
  (value): value is GraphNode => {
    if (typeof value !== "string") {
      return false;
    }
    if (
      value === "context" ||
      value === "router" ||
      value === "response" ||
      value === "react" ||
      value === "plan-and-execute"
    ) {
      return true;
    }
    return (
      value.startsWith("reflect:") &&
      value.slice("reflect:".length).trim().length > 0
    );
  },
  { message: "Invalid graph node identifier" },
);

export const contextBreakdownSchema = z.object({
  instructions: nonNegativeInt,
  memories: nonNegativeInt,
  history: nonNegativeInt,
  userMessage: nonNegativeInt,
});

const baseTraceFields = {
  sequence: z.number().int().positive(),
  node: graphNodeSchema,
};

export const traceEventSchema: z.ZodType<TraceEvent> = z.discriminatedUnion(
  "type",
  [
    z.object({
      ...baseTraceFields,
      type: z.literal("context"),
      contextBreakdown: contextBreakdownSchema,
    }),
    z.object({
      ...baseTraceFields,
      type: z.literal("route"),
      route: routeName,
      reason: z.string(),
      source: z.enum(["automatic", "override"]),
    }),
    z.object({
      ...baseTraceFields,
      type: z.literal("fallback"),
      fromModel: nonEmptyTrimmedString,
      toModel: nonEmptyTrimmedString,
      reason: z.string(),
    }),
    z.object({
      ...baseTraceFields,
      type: z.literal("thought"),
      content: z.string(),
    }),
    z.object({
      ...baseTraceFields,
      type: z.literal("action"),
      action: z.object({
        tool: nonEmptyTrimmedString,
        args: z.record(z.string(), z.unknown()),
      }),
    }),
    z.object({
      ...baseTraceFields,
      type: z.literal("observation"),
      observation: z.object({
        tool: nonEmptyTrimmedString,
        result: z.string(),
      }),
    }),
    z.object({
      ...baseTraceFields,
      type: z.literal("plan"),
      steps: z.array(z.string()),
    }),
    z.object({
      ...baseTraceFields,
      type: z.literal("critique"),
      content: z.string(),
    }),
    z.object({
      ...baseTraceFields,
      type: z.literal("summarize"),
      messageCount: nonNegativeInt,
    }),
    z.object({
      ...baseTraceFields,
      type: z.literal("answer"),
      content: z.string(),
    }),
  ],
);

export const persistedRequestMetricsSchema = z.object({
  llmCalls: nonNegativeInt,
  latencyMs: z.number().finite().nonnegative(),
  historyMessages: nonNegativeInt,
  promptTokens: nonNegativeInt.nullable(),
  modelUsed: nonEmptyTrimmedString.nullable(),
  contextBreakdown: contextBreakdownSchema,
});

export const persistedRequestStatusSchema = z.enum(["ok", "error"]);
export type PersistedRequestStatus = z.infer<typeof persistedRequestStatusSchema>;

const persistedRequestSummaryBaseSchema = z.object({
  requestId: nonEmptyTrimmedString,
  conversationId: nonEmptyTrimmedString,
  userId: nonEmptyTrimmedString,
  route: routeName.nullable(),
  status: persistedRequestStatusSchema,
  createdAt: nonEmptyTrimmedString,
  metrics: persistedRequestMetricsSchema,
});

export const persistedRequestSummarySchema =
  persistedRequestSummaryBaseSchema.refine(
    (value) => value.status === "error" || value.route !== null,
    {
      message: "Completed requests with status 'ok' must define a route",
      path: ["route"],
    },
  );

export const persistedRequestRecordSchema = persistedRequestSummaryBaseSchema
  .extend({
    trace: z.array(traceEventSchema),
  })
  .refine((value) => value.status === "error" || value.route !== null, {
    message: "Completed requests with status 'ok' must define a route",
    path: ["route"],
  });

export interface PersistedRequestMetrics {
  llmCalls: number;
  latencyMs: number;
  historyMessages: number;
  promptTokens: number | null;
  modelUsed: string | null;
  contextBreakdown: ContextBreakdown;
}

export interface PersistedRequestSummary {
  requestId: string;
  conversationId: string;
  userId: string;
  route: Route | null;
  status: PersistedRequestStatus;
  createdAt: string;
  metrics: PersistedRequestMetrics;
}

export interface PersistedRequestRecord extends PersistedRequestSummary {
  trace: TraceEvent[];
}

export interface RequestTraceStore {
  save(record: PersistedRequestRecord): Promise<void>;
  getById(requestId: string): Promise<PersistedRequestRecord | null>;
  listSince(sinceIso: string): Promise<PersistedRequestSummary[]>;
}

export function extractTraceEventPayload(
  event: TraceEvent,
): Record<string, unknown> {
  const validated = traceEventSchema.parse(event);
  const { sequence: _sequence, node: _node, type: _type, ...payload } = validated;
  return structuredClone(payload);
}

export function reconstructTraceEvent(input: {
  sequence: number;
  node: string;
  type: string;
  payload: unknown;
}): TraceEvent {
  if (
    typeof input.payload !== "object" ||
    input.payload === null ||
    Array.isArray(input.payload)
  ) {
    throw new TypeError("Stored trace event payload must be a JSON object");
  }

  return traceEventSchema.parse({
    ...input.payload,
    sequence: input.sequence,
    node: input.node,
    type: input.type,
  });
}

function cloneRecord(record: PersistedRequestRecord): PersistedRequestRecord {
  const cloned = structuredClone(record);
  cloned.trace.sort((left, right) => left.sequence - right.sequence);
  return cloned;
}

export class MemoryRequestTraceStore implements RequestTraceStore {
  private readonly records = new Map<string, PersistedRequestRecord>();

  async save(record: PersistedRequestRecord): Promise<void> {
    const validated = persistedRequestRecordSchema.parse(record);
    if (this.records.has(validated.requestId)) {
      throw new Error(`Duplicate request ID '${validated.requestId}'`);
    }
    const sequences = new Set<number>();
    for (const event of validated.trace) {
      if (sequences.has(event.sequence)) {
        throw new Error(
          `Duplicate trace sequence '${event.sequence}' for request '${validated.requestId}'`,
        );
      }
      sequences.add(event.sequence);
    }
    this.records.set(validated.requestId, cloneRecord(validated));
  }

  async getById(requestId: string): Promise<PersistedRequestRecord | null> {
    const found = this.records.get(requestId);
    return found ? cloneRecord(found) : null;
  }

  async listSince(sinceIso: string): Promise<PersistedRequestSummary[]> {
    const cutoffMs = Date.parse(sinceIso);
    if (Number.isNaN(cutoffMs)) {
      throw new RangeError(`Invalid ISO timestamp '${sinceIso}'`);
    }

    return [...this.records.values()]
      .filter((record) => Date.parse(record.createdAt) >= cutoffMs)
      .sort(
        (left, right) =>
          left.createdAt.localeCompare(right.createdAt) ||
          left.requestId.localeCompare(right.requestId),
      )
      .map((record) => {
        const { trace: _trace, ...summary } = cloneRecord(record);
        return summary;
      });
  }
}
