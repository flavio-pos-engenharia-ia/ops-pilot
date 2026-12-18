import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import { inputTokensFromMessage } from "../context/tokens.js";
import { createModel, runWithModelNode } from "./model.js";
import { sequenceTraceEvents } from "./trace.js";
import {
  parseStrategyInput,
  type ReasoningStrategy,
  type StrategyExecutionContext,
  type StrategyResult,
  type TraceEvent,
  type TraceEventDraft,
} from "./types.js";

const reflectionOptionsSchema = z.object({
  maxReflections: z.number().int().nonnegative().default(2),
});

const verdictSchema = z.object({
  approved: z.boolean(),
  feedback: z
    .string()
    .describe("Se reprovado, indique o que corrigir de forma específica e acionável."),
});

const CRITIC_PROMPT =
  "Avalie a resposta APENAS contra o pedido e as observações fornecidas. Não use conhecimento externo nem fatos que não estejam nas observações. Aprove somente se a resposta atende ao pedido e está sustentada pelas observações. Se reprovar, forneça feedback específico e acionável.";

export interface ReflectionOptions {
  maxReflections?: number;
  modelFactory?: () => BaseChatModel;
}

export function observationsOf(trace: readonly TraceEvent[]): string {
  return trace
    .flatMap((event) =>
      event.type === "observation"
        ? [`${event.observation.tool}: ${event.observation.result}`]
        : [],
    )
    .join("\n");
}

function traceDrafts(trace: readonly TraceEvent[]): TraceEventDraft[] {
  return trace.map(({ sequence: _sequence, ...event }) => event);
}

async function critique(
  model: BaseChatModel,
  input: string,
  result: StrategyResult,
): Promise<{
  verdict: z.infer<typeof verdictSchema>;
  inputTokens: number | null;
}> {
  const prompt = [
    `Pedido: ${input}`,
    `Observações:\n${observationsOf(result.trace)}`,
    `Resposta: ${result.answer}`,
  ].join("\n");
  const output = await model
    .withStructuredOutput(verdictSchema, { includeRaw: true })
    .invoke([new SystemMessage(CRITIC_PROMPT), new HumanMessage(prompt)]);
  const hasRawOutput =
    output !== null &&
    typeof output === "object" &&
    "raw" in output &&
    "parsed" in output;
  const parsed = hasRawOutput ? output.parsed : output;

  return {
    verdict: verdictSchema.parse(parsed),
    inputTokens: hasRawOutput ? inputTokensFromMessage(output.raw) : null,
  };
}

export function withReflection(
  strategy: ReasoningStrategy,
  options: ReflectionOptions = {},
): ReasoningStrategy {
  const { maxReflections } = reflectionOptionsSchema.parse({
    maxReflections: options.maxReflections,
  });
  const modelFactory = options.modelFactory ?? createModel;

  return {
    name: `reflect:${strategy.name}`,
    async run(
      unvalidatedInput,
      context?: StrategyExecutionContext,
    ) {
      const input = parseStrategyInput(unvalidatedInput);
      const started = performance.now();
      const trace: TraceEventDraft[] = [];
      let totalLlmCalls = 0;
      let latestResult = await strategy.run(input, context);
      totalLlmCalls += latestResult.metrics.llmCalls;
      let totalPromptTokens = latestResult.metrics.promptTokens ?? 0;
      let hasCompletePromptTokenUsage =
        latestResult.metrics.promptTokens !== null;
      trace.push(...traceDrafts(latestResult.trace));
      let model: BaseChatModel | undefined;

      for (let reflection = 0; reflection < maxReflections; reflection += 1) {
        const activeModel = (model ??= modelFactory());
        const criticNode = `reflect:${strategy.name}` as const;
        const {
          value: { verdict, inputTokens },
          fallbackEvents,
        } = await runWithModelNode(criticNode, () =>
          critique(activeModel, input.question, latestResult),
        );
        if (inputTokens === null) {
          hasCompletePromptTokenUsage = false;
        } else {
          totalPromptTokens += inputTokens;
        }
        totalLlmCalls += 1;
        trace.push(
          ...fallbackEvents,
          {
            node: criticNode, type: "critique",
            content: `approved=${verdict.approved}; feedback=${verdict.feedback}`,
          },
        );

        if (verdict.approved) {
          break;
        }

        latestResult = await strategy.run({
          ...input,
          question: `${input.question}\n\nFeedback da revisão:\n${verdict.feedback}`,
        }, context);
        totalLlmCalls += latestResult.metrics.llmCalls;
        if (latestResult.metrics.promptTokens === null) {
          hasCompletePromptTokenUsage = false;
        } else {
          totalPromptTokens += latestResult.metrics.promptTokens;
        }
        trace.push(...traceDrafts(latestResult.trace));
      }

      return {
        ...latestResult,
        trace: sequenceTraceEvents(trace),
        metrics: {
          llmCalls: totalLlmCalls,
          latencyMs: Math.max(0, performance.now() - started),
          promptTokens: hasCompletePromptTokenUsage ? totalPromptTokens : null,
        },
      };
    },
  };
}
