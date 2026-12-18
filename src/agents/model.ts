import { AsyncLocalStorage } from "node:async_hooks";
import type {
  BaseLanguageModelInput,
  StructuredOutputMethodOptions,
} from "@langchain/core/language_models/base";
import {
  BaseChatModel,
  type BaseChatModelCallOptions,
  type BindToolsInput,
} from "@langchain/core/language_models/chat_models";
import { AIMessageChunk, type BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import {
  Runnable,
  RunnableLambda,
  type RunnableConfig,
} from "@langchain/core/runnables";
import { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import { ModelUnavailableError } from "../services/domain-errors.js";
import type { GraphNode, TraceEventDraft } from "./types.js";

export const DEFAULT_FALLBACK_REASON =
  "Falha no modelo primário após novas tentativas; modelo reserva acionado.";

const modelEnvironmentSchema = z.object({
  OPENROUTER_API_KEY: z.string().trim().min(1),
  OPENROUTER_MODEL: z.string().trim().min(1),
  OPENROUTER_MODEL_FALLBACK: z.string().trim().min(1),
});

const createModelOptionsSchema = z.object({
  maxPrimaryAttempts: z.number().int().positive().default(2),
  maxFallbackAttempts: z.number().int().positive().default(2),
});

export interface ModelConfig {
  apiKey: string;
  primaryModel: string;
  fallbackModel: string;
}

export interface CreateModelOptions {
  maxPrimaryAttempts?: number;
  maxFallbackAttempts?: number;
  clientFactory?: (modelName: string, apiKey: string) => BaseChatModel;
}

export interface FallbackNotice {
  fromModel: string;
  toModel: string;
  reason: string;
}

export type FallbackTraceEventDraft = TraceEventDraft & { type: "fallback" };

interface TurnResilienceStore {
  primaryModelUsed: string | null;
  fallbackModelUsed: string | null;
}

interface ResilienceContextStore {
  turn: TurnResilienceStore | null;
  node: GraphNode | null;
  events: FallbackTraceEventDraft[];
}

const resilienceStorage = new AsyncLocalStorage<ResilienceContextStore>();
const messageFallbacks = new WeakMap<object, FallbackNotice>();

export function parseModelConfig(
  environment: NodeJS.ProcessEnv = process.env,
): ModelConfig {
  const parsed = modelEnvironmentSchema.parse(environment);
  return {
    apiKey: parsed.OPENROUTER_API_KEY,
    primaryModel: parsed.OPENROUTER_MODEL,
    fallbackModel: parsed.OPENROUTER_MODEL_FALLBACK,
  };
}

export async function runWithModelTurn<T>(
  fn: () => Promise<T>,
  defaultPrimaryModel: string | null = null,
): Promise<{ value: T; modelUsed: string | null }> {
  const turn: TurnResilienceStore = {
    primaryModelUsed: null,
    fallbackModelUsed: null,
  };
  const value = await resilienceStorage.run(
    { turn, node: null, events: [] },
    fn,
  );
  return {
    value,
    modelUsed:
      turn.fallbackModelUsed ?? turn.primaryModelUsed ?? defaultPrimaryModel,
  };
}

export async function runWithModelNode<T>(
  node: GraphNode,
  fn: () => Promise<T>,
): Promise<{ value: T; fallbackEvents: FallbackTraceEventDraft[] }> {
  const parent = resilienceStorage.getStore();
  const events: FallbackTraceEventDraft[] = [];
  const value = await resilienceStorage.run(
    {
      turn: parent?.turn ?? null,
      node,
      events,
    },
    fn,
  );
  return { value, fallbackEvents: events };
}

export function consumeMessageFallback(
  message: object,
): FallbackNotice | undefined {
  const notice = messageFallbacks.get(message);
  if (notice) {
    messageFallbacks.delete(message);
  }
  return notice;
}

export function attachMessageFallback(
  target: unknown,
  notice: FallbackNotice,
): void {
  if (typeof target !== "object" || target === null) {
    return;
  }
  messageFallbacks.set(target, notice);
  if (
    "raw" in target &&
    typeof target.raw === "object" &&
    target.raw !== null
  ) {
    messageFallbacks.set(target.raw, notice);
  }
}

function recordPrimarySuccess(primaryModel: string): void {
  const store = resilienceStorage.getStore();
  if (store?.turn && store.turn.primaryModelUsed === null) {
    store.turn.primaryModelUsed = primaryModel;
  }
}

function recordFallbackSuccess(notice: FallbackNotice, output: unknown): void {
  attachMessageFallback(output, notice);
  const store = resilienceStorage.getStore();
  if (store?.turn) {
    store.turn.fallbackModelUsed = notice.toModel;
  }
  if (store?.node) {
    store.events.push({
      node: store.node,
      type: "fallback",
      ...notice,
    });
  }
}

export function createOpenRouterChatModel(
  modelName: string,
  apiKey: string,
): ChatOpenAI {
  return new ChatOpenAI({
    model: modelName,
    apiKey,
    configuration: { baseURL: "https://openrouter.ai/api/v1" },
    temperature: 0,
    maxRetries: 0,
  });
}

class ResilientChatModel extends BaseChatModel {
  constructor(
    private readonly primary: BaseChatModel,
    private readonly fallback: BaseChatModel,
    private readonly primaryModel: string,
    private readonly fallbackModel: string,
    private readonly maxPrimaryAttempts: number,
    private readonly maxFallbackAttempts: number,
  ) {
    super({ disableStreaming: true });
  }

  _llmType(): string {
    return "resilient-openrouter";
  }

  private composeResilientRunnable<RunInput, RunOutput>(
    primaryRunnable: Runnable<RunInput, RunOutput>,
    fallbackRunnable: Runnable<RunInput, RunOutput>,
  ): Runnable<RunInput, RunOutput> {
    const retriedPrimary = primaryRunnable.withRetry({
      stopAfterAttempt: this.maxPrimaryAttempts,
    });
    const retriedFallback = fallbackRunnable.withRetry({
      stopAfterAttempt: this.maxFallbackAttempts,
    });

    const observedPrimary = RunnableLambda.from(
      async (input: RunInput, config?: RunnableConfig): Promise<RunOutput> => {
        const output = await retriedPrimary.invoke(input, config);
        recordPrimarySuccess(this.primaryModel);
        return output;
      },
    );

    const observedFallback = RunnableLambda.from(
      async (input: RunInput, config?: RunnableConfig): Promise<RunOutput> => {
        const output = await retriedFallback.invoke(input, config);
        recordFallbackSuccess(
          {
            fromModel: this.primaryModel,
            toModel: this.fallbackModel,
            reason: DEFAULT_FALLBACK_REASON,
          },
          output,
        );
        return output;
      },
    );

    const withFallbacks = observedPrimary.withFallbacks([observedFallback]);
    return RunnableLambda.from(
      async (input: RunInput, config?: RunnableConfig): Promise<RunOutput> => {
        try {
          return await withFallbacks.invoke(input, config);
        } catch (error) {
          if (config?.signal?.aborted) {
            throw error;
          }
          throw new ModelUnavailableError(error);
        }
      },
    );
  }

  override async invoke(
    input: BaseLanguageModelInput,
    options?: Partial<BaseChatModelCallOptions>,
  ): Promise<AIMessageChunk> {
    const pipeline = this.composeResilientRunnable<
      BaseLanguageModelInput,
      AIMessageChunk
    >(this.primary, this.fallback);
    return pipeline.invoke(input, options);
  }

  async _generate(
    messages: BaseMessage[],
    options: this["ParsedCallOptions"],
  ): Promise<ChatResult> {
    const message = await this.invoke(messages, options);
    return {
      generations: [
        {
          message,
          text: typeof message.content === "string" ? message.content : "",
        },
      ],
    };
  }

  override bindTools(
    tools: BindToolsInput[],
    kwargs?: Partial<BaseChatModelCallOptions>,
  ): Runnable<
    BaseLanguageModelInput,
    AIMessageChunk,
    BaseChatModelCallOptions
  > {
    if (!this.primary.bindTools || !this.fallback.bindTools) {
      throw new Error("Configured models do not support tool binding");
    }
    const primaryBound = this.primary.bindTools(tools, kwargs);
    const fallbackBound = this.fallback.bindTools(tools, kwargs);
    return this.composeResilientRunnable(
      primaryBound,
      fallbackBound,
    ) as Runnable<
      BaseLanguageModelInput,
      AIMessageChunk,
      BaseChatModelCallOptions
    >;
  }

  override withStructuredOutput<
    RunOutput extends Record<string, any> = Record<string, any>,
  >(
    outputSchema: unknown,
    config: StructuredOutputMethodOptions<true>,
  ): Runnable<BaseLanguageModelInput, { raw: BaseMessage; parsed: RunOutput }>;
  override withStructuredOutput<
    RunOutput extends Record<string, any> = Record<string, any>,
  >(
    outputSchema: unknown,
    config?: StructuredOutputMethodOptions<false>,
  ): Runnable<BaseLanguageModelInput, RunOutput>;
  override withStructuredOutput<
    RunOutput extends Record<string, any> = Record<string, any>,
  >(
    outputSchema: unknown,
    config?: StructuredOutputMethodOptions<boolean>,
  ): Runnable<
    BaseLanguageModelInput,
    RunOutput | { raw: BaseMessage; parsed: RunOutput }
  > {
    const primaryStructured = this.primary.withStructuredOutput<RunOutput>(
      outputSchema as Record<string, any>,
      config as StructuredOutputMethodOptions<false> | undefined,
    );
    const fallbackStructured = this.fallback.withStructuredOutput<RunOutput>(
      outputSchema as Record<string, any>,
      config as StructuredOutputMethodOptions<false> | undefined,
    );
    return this.composeResilientRunnable(primaryStructured, fallbackStructured);
  }
}

export function createModel(
  environment: NodeJS.ProcessEnv = process.env,
  options: CreateModelOptions = {},
): BaseChatModel {
  const { apiKey, primaryModel, fallbackModel } = parseModelConfig(environment);
  const { maxPrimaryAttempts, maxFallbackAttempts } =
    createModelOptionsSchema.parse({
      maxPrimaryAttempts: options.maxPrimaryAttempts,
      maxFallbackAttempts: options.maxFallbackAttempts,
    });
  const clientFactory = options.clientFactory ?? createOpenRouterChatModel;
  const primary = clientFactory(primaryModel, apiKey);
  const fallback = clientFactory(fallbackModel, apiKey);

  return new ResilientChatModel(
    primary,
    fallback,
    primaryModel,
    fallbackModel,
    maxPrimaryAttempts,
    maxFallbackAttempts,
  );
}
