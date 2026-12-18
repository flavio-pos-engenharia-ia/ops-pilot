import { AIMessage, BaseMessage, ToolMessage } from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { performance } from "node:perf_hooks";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import {
  inputTokensFromMessage,
  sumReportedInputTokens,
} from "../context/tokens.js";
import {
  attachMessageFallback,
  consumeMessageFallback,
  runWithModelNode,
  type FallbackTraceEventDraft,
} from "./model.js";
import { createTraceRecorder } from "./trace.js";
import {
  parseStrategyInput,
  type ReasoningStrategy,
  type StrategyExecutionContext,
} from "./types.js";

function iterationLimitMessage(limit: number): string {
  const noun = limit === 1 ? "iteração" : "iterações";
  return `Execução encerrada ao atingir o limite de ${limit} ${noun}.`;
}

export interface ReactStrategyDependencies {
  modelFactory: () => BaseChatModel;
  tools: readonly StructuredToolInterface[];
}

function messageText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }

  if (!Array.isArray(content)) {
    return "";
  }

  return content
    .flatMap((part) => {
      if (
        typeof part === "object" &&
        part !== null &&
        "text" in part &&
        typeof part.text === "string"
      ) {
        return [part.text];
      }

      return [];
    })
    .join("");
}

function toolResultText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }

  const text = messageText(content);
  return text || JSON.stringify(content);
}

function completedToolCalls(messages: readonly BaseMessage[]): Map<string, number> {
  const completed = new Map<string, number>();

  for (const message of messages) {
    if (message instanceof ToolMessage && message.tool_call_id) {
      completed.set(
        message.tool_call_id,
        (completed.get(message.tool_call_id) ?? 0) + 1,
      );
    }
  }

  return completed;
}

function traceMessages(
  messages: readonly BaseMessage[],
  fallbackEvents: readonly FallbackTraceEventDraft[],
) {
  const trace = createTraceRecorder();
  const completedCalls = completedToolCalls(messages);
  let finalAnswer: string | undefined;
  let emittedFallbacks = 0;

  for (const message of messages) {
    if (message instanceof AIMessage) {
      const fallback = consumeMessageFallback(message);
      if (fallback) {
        emittedFallbacks += 1;
        trace.add({
          node: "react",
          type: "fallback",
          ...fallback,
        });
      }
      const toolCalls = message.tool_calls ?? [];

      if (toolCalls.length > 0) {
        trace.add({
          node: "react", type: "thought",
          content: "O agente selecionou ferramentas para avançar a solicitação.",
        });
      }

      for (const call of toolCalls) {
        if (!call.id) {
          continue;
        }

        const remainingUses = completedCalls.get(call.id) ?? 0;
        if (remainingUses > 0) {
          trace.add({
            node: "react", type: "action",
            action: { tool: call.name, args: call.args },
          });
          completedCalls.set(call.id, remainingUses - 1);
        }
      }

      if ((message.tool_calls?.length ?? 0) === 0) {
        const content = messageText(message.content).trim();
        if (content) {
          finalAnswer = content;
        }
      }
    } else if (message instanceof ToolMessage) {
      trace.add({
        node: "react", type: "observation",
        observation: {
          tool: message.name ?? "tool",
          result: toolResultText(message.content),
        },
      });
    }
  }

  if (!finalAnswer) {
    throw new Error("ReAct agent completed without a text answer");
  }

  for (const remaining of fallbackEvents.slice(emittedFallbacks)) {
    trace.add(remaining);
  }
  trace.add({ node: "react", type: "answer", content: finalAnswer });
  return { answer: finalAnswer, trace: trace.events };
}

export function createReactStrategy(
  dependencies: ReactStrategyDependencies,
): ReasoningStrategy {
  return {
    name: "react",
    async run(unvalidatedInput, context?: StrategyExecutionContext) {
      const input = parseStrategyInput(unvalidatedInput);
      const started = performance.now();
      const model = dependencies.modelFactory();
      const agent = createReactAgent({
        llm: model,
        tools: [...dependencies.tools, ...(context?.tools ?? [])],
        postModelHook: (state) => {
          const assistantCalls = state.messages.filter(
            (message) => message instanceof AIMessage,
          ).length;
          const lastMessage = state.messages.at(-1);

          if (
            assistantCalls < input.maxIterations ||
            !(lastMessage instanceof AIMessage) ||
            (lastMessage.tool_calls?.length ?? 0) === 0
          ) {
            return {};
          }

          const replacement = new AIMessage({
            ...(lastMessage.id ? { id: lastMessage.id } : {}),
            content: iterationLimitMessage(input.maxIterations),
            ...(lastMessage.usage_metadata
              ? { usage_metadata: lastMessage.usage_metadata }
              : {}),
          });
          const fallback = consumeMessageFallback(lastMessage);
          if (fallback) {
            attachMessageFallback(replacement, fallback);
          }
          return {
            messages: [replacement],
          };
        },
      });
      const { value: result, fallbackEvents } = await runWithModelNode(
        "react",
        () =>
          agent.invoke(
            { messages: [{ role: "user", content: input.question }] },
            { recursionLimit: input.maxIterations * 4 + 4 },
          ),
      );
      const output = traceMessages(result.messages, fallbackEvents);
      const llmCalls = result.messages.filter(
        (message) => message instanceof AIMessage,
      ).length;
      const promptTokens = sumReportedInputTokens(
        result.messages
          .filter((message) => message instanceof AIMessage)
          .map(inputTokensFromMessage),
      );

      return {
        ...output,
        metrics: {
          llmCalls,
          latencyMs: Math.max(0, performance.now() - started),
          promptTokens,
        },
      };
    },
  };
}
