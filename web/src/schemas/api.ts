import { z } from "zod";

const nonEmptyTrimmedString = z.string().trim().min(1);
const nonNegativeInt = z.number().int().nonnegative();

export const DEFAULT_API_BASE_URL = "http://localhost:3000";

export const themeModeSchema = z.enum(["system", "light", "dark"]);
export type ThemeMode = z.infer<typeof themeModeSchema>;

export function normalizeApiBaseUrl(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error("Informe uma URL válida para a API (ex.: http://localhost:3000).");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Formato de URL inválido. Inclua http:// ou https://.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("A URL da API deve utilizar o protocolo http:// ou https://.");
  }

  if (parsed.search || parsed.hash) {
    throw new Error("A URL base da API não deve conter query string ou fragmento (#).");
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${normalizedPath}`;
}

export const apiBaseUrlSchema = z.string().transform((value, context) => {
  try {
    return normalizeApiBaseUrl(value);
  } catch (error) {
    context.addIssue({
      code: "custom",
      message:
        error instanceof Error
          ? error.message
          : "Informe uma URL válida para a API.",
    });
    return z.NEVER;
  }
});

export const routeNameSchema = z.enum([
  "react",
  "plan-and-execute",
  "reflect:react",
]);
export type RouteName = z.infer<typeof routeNameSchema>;

export type GraphNode =
  | RouteName
  | "context"
  | "router"
  | "response"
  | `reflect:${string}`;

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
  { message: "Identificador de nó do grafo inválido" },
);

export const contextBreakdownSchema = z.object({
  instructions: nonNegativeInt,
  memories: nonNegativeInt,
  history: nonNegativeInt,
  userMessage: nonNegativeInt,
});
export type ContextBreakdown = z.infer<typeof contextBreakdownSchema>;

const baseTraceFields = {
  sequence: z.number().int().positive(),
  node: graphNodeSchema,
};

export const traceEventSchema = z.discriminatedUnion("type", [
  z.object({
    ...baseTraceFields,
    type: z.literal("context"),
    contextBreakdown: contextBreakdownSchema,
  }),
  z.object({
    ...baseTraceFields,
    type: z.literal("route"),
    route: routeNameSchema,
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
]);
export type TraceEvent = z.infer<typeof traceEventSchema>;

export const publicChatMetricsSchema = z.object({
  llmCalls: nonNegativeInt,
  latencySeconds: z.number().finite().nonnegative(),
  historyMessages: nonNegativeInt,
  promptTokens: nonNegativeInt.nullable(),
  modelUsed: nonEmptyTrimmedString.nullable(),
  contextBreakdown: contextBreakdownSchema,
});
export type PublicChatMetrics = z.infer<typeof publicChatMetricsSchema>;

export const chatCompletedPayloadSchema = z.object({
  requestId: nonEmptyTrimmedString,
  conversationId: nonEmptyTrimmedString,
  answer: z.string(),
  metrics: publicChatMetricsSchema,
  trace: z.array(traceEventSchema).optional(),
});
export type ChatCompletedPayload = z.infer<typeof chatCompletedPayloadSchema>;

export const pendingApprovalActionSchema = z.object({
  tool: nonEmptyTrimmedString,
  summary: z.string().trim().min(1).optional(),
  args: z.record(z.string(), z.unknown()).default({}),
});
export type PendingApprovalAction = z.infer<typeof pendingApprovalActionSchema>;

export const chatPendingApprovalPayloadSchema = z.object({
  status: z.literal("pending_approval").default("pending_approval"),
  approvalId: nonEmptyTrimmedString,
  requestId: nonEmptyTrimmedString,
  conversationId: nonEmptyTrimmedString,
  action: pendingApprovalActionSchema,
  expiresAt: z.string().optional(),
});
export type ChatPendingApprovalPayload = z.infer<
  typeof chatPendingApprovalPayloadSchema
>;

export const chatHttpOutcomeSchema = z.discriminatedUnion("httpStatus", [
  z.object({
    httpStatus: z.literal(200),
    payload: chatCompletedPayloadSchema,
  }),
  z.object({
    httpStatus: z.literal(202),
    payload: chatPendingApprovalPayloadSchema,
  }),
]);
export type ChatHttpOutcome = z.infer<typeof chatHttpOutcomeSchema>;

export const approvalDecisionSchema = z.enum(["approve", "deny"]);
export type ApprovalDecision = z.infer<typeof approvalDecisionSchema>;

export const approvalDecisionResponseSchema = z.object({
  status: z.enum(["approved", "denied"]),
  approvalId: nonEmptyTrimmedString,
  requestId: nonEmptyTrimmedString,
  conversationId: nonEmptyTrimmedString,
  answer: z.string(),
  metrics: publicChatMetricsSchema.optional(),
  trace: z.array(traceEventSchema).optional(),
});
export type ApprovalDecisionResponse = z.infer<
  typeof approvalDecisionResponseSchema
>;

export const persistedRequestResponseSchema = z.object({
  requestId: nonEmptyTrimmedString,
  conversationId: nonEmptyTrimmedString,
  userId: nonEmptyTrimmedString.optional(),
  route: routeNameSchema.nullable().optional(),
  status: z.enum(["ok", "error"]).optional(),
  createdAt: nonEmptyTrimmedString,
  metrics: publicChatMetricsSchema,
  trace: z.array(traceEventSchema),
});
export type PersistedRequestResponse = z.infer<
  typeof persistedRequestResponseSchema
>;

export const apiErrorEnvelopeSchema = z.union([
  z.object({
    error: z.object({
      code: z.string(),
      message: z.string(),
    }),
  }),
  z.object({
    issues: z.array(
      z.object({
        message: z.string(),
        path: z.array(z.union([z.string(), z.number()])).optional(),
      }),
    ),
  }),
]);
