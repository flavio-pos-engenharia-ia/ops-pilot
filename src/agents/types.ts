import type { BuildContext } from "../context/context-builder.js";
import { z } from "zod";
import type { StructuredToolInterface } from "@langchain/core/tools";

const strategyInputSchema = z.object({
  question: z.string().trim().min(1),
  maxIterations: z.number().int().positive(),
});

export interface StrategyInput {
  question: string;
  maxIterations: number;
}

export const routeName = z.enum(["react", "plan-and-execute", "reflect:react"]);
export type Route = z.infer<typeof routeName>;
export type RouteSource = "automatic" | "override";
export type GraphNode = Route | "context" | "router" | "response" | `reflect:${string}`;

export type TraceEventDraft = { node: GraphNode } & (
  | { type: "context"; contextBreakdown: BuildContext["contextBreakdown"] }
  | { type: "route"; route: Route; reason: string; source: RouteSource }
  | { type: "fallback"; fromModel: string; toModel: string; reason: string }
  | { type: "thought"; content: string }
  | { type: "action"; action: { tool: string; args: Record<string, unknown> } }
  | { type: "observation"; observation: { tool: string; result: string } }
  | { type: "plan"; steps: string[] }
  | { type: "critique"; content: string }
  | { type: "summarize"; messageCount: number }
  | { type: "answer"; content: string }
);

export type TraceEvent = TraceEventDraft & { sequence: number };

export interface StrategyMetrics {
  llmCalls: number;
  latencyMs: number;
  promptTokens: number | null;
  modelUsed?: string | null;
}

export interface StrategyResult {
  answer: string;
  trace: TraceEvent[];
  metrics: StrategyMetrics;
}

export interface StrategyExecutionContext {
  tools?: readonly StructuredToolInterface[];
}

export interface ReasoningStrategy {
  name: string;
  run(
    input: StrategyInput,
    context?: StrategyExecutionContext,
  ): Promise<StrategyResult>;
}

export function parseStrategyInput(input: StrategyInput): StrategyInput {
  return strategyInputSchema.parse(input);
}
