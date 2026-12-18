import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { createProductionGraph, type GraphDependencies } from "../agents/production-graph.js";
import {
  buildMutationSummary,
  runWithApprovalGate,
  type InterceptedMutation,
} from "../agents/approval-tools.js";
import {
  runWithModelNode,
  runWithModelTurn,
  type FallbackTraceEventDraft,
} from "../agents/model.js";
import { routeName } from "../agents/types.js";
import type {
  StrategyResult,
  TraceEventDraft,
} from "../agents/types.js";
import { sequenceTraceEvents } from "../agents/trace.js";
import type {
  ConversationMessage,
  ConversationSummary,
  ConversationStore,
} from "../store/conversation-store.js";
import {
  MemoryRequestTraceStore,
  type RequestTraceStore,
} from "../store/request-trace-store.js";
import {
  MemoryApprovalStore,
  mutatingOpsToolNameSchema,
  type ApprovalStore,
  type MutatingOpsToolName,
} from "../store/approval-store.js";
import { createTraceLogger, type TraceLogger } from "../obs/logger.js";
import type {
  ConversationSummarizer,
  ConversationSummarizerResult,
} from "./conversation-summarizer.js";
import type { MemoryMatch, MemoryStore } from "../memory/memory-store.js";
import type { LearningReflector } from "../memory/learning-reflector.js";
import {
  parseContextBudgets,
  type ContextBudgets,
} from "../context/context-builder.js";
import { sumReportedInputTokens } from "../context/tokens.js";
import {
  ChatTimeoutError,
  ConversationSummaryUnavailableError,
  ConversationNotFoundError,
  MemoryUnavailableError,
  ModelUnavailableError,
  RequestTracePersistenceError,
  UnknownStrategyError,
} from "./domain-errors.js";

const chatServiceOptionsSchema = z.object({
  timeoutMs: z.number().int().positive().default(180_000),
});

const conciseResponseGuidance =
  "Responda de forma concisa, incluindo apenas informações necessárias. Se uma consulta externa falhar, informe brevemente a limitação.";

export interface ChatRequest {
  requestId?: string;
  userId: string;
  message: string;
  conversationId?: string;
  strategy?: string;
  reflect?: boolean;
  requireApproval?: boolean;
}

export interface PendingApprovalChatResult {
  status: "pending_approval";
  approvalId: string;
  requestId: string;
  conversationId: string;
  action: {
    tool: MutatingOpsToolName;
    summary: string;
    args: Record<string, unknown>;
  };
}

export interface ContextBreakdown {
  instructions: number;
  memories: number;
  history: number;
  userMessage: number;
}

export interface ChatServiceResult extends Omit<StrategyResult, "metrics"> {
  requestId: string;
  conversationId: string;
  metrics: Omit<StrategyResult["metrics"], "modelUsed"> & {
    modelUsed: string | null;
    historyMessages: number;
    contextBreakdown: ContextBreakdown;
  };
}

export interface ChatServiceDependencies extends GraphDependencies {
  conversations: ConversationStore;
  memory: MemoryStore;
  summarizer: ConversationSummarizer;
  requests?: RequestTraceStore;
  approvals?: ApprovalStore;
  logger?: TraceLogger;
  now?: () => Date;
  primaryModel?: string | null;
  learningReflector?: LearningReflector;
  forgetPreferenceToolFactory?: (
    userId: string,
    memoryIds: readonly number[],
  ) => StructuredToolInterface;
  timeoutMs?: number;
  contextBudgets?: ContextBudgets;
}

const HISTORY_LIMIT = 8;
const SUMMARY_BATCH_SIZE = 8;

export class ChatService {
  private readonly timeoutMs: number;
  private readonly contextBudgets: ContextBudgets;
  private readonly graph: ReturnType<typeof createProductionGraph>;
  private readonly requests: RequestTraceStore;
  private readonly approvals: ApprovalStore;
  private readonly logger: TraceLogger;
  private readonly now: () => Date;

  constructor(private readonly dependencies: ChatServiceDependencies) {
    this.timeoutMs = chatServiceOptionsSchema.parse({
      timeoutMs: dependencies.timeoutMs,
    }).timeoutMs;
    this.contextBudgets =
      dependencies.contextBudgets ?? parseContextBudgets();
    this.graph = createProductionGraph(dependencies);
    this.requests = dependencies.requests ?? new MemoryRequestTraceStore();
    this.approvals = dependencies.approvals ?? new MemoryApprovalStore();
    this.logger = dependencies.logger ?? createTraceLogger();
    this.now = dependencies.now ?? (() => new Date());
  }

  async executeWithApproval(
    request: ChatRequest,
  ): Promise<
    | ({ status: "completed" } & ChatServiceResult)
    | PendingApprovalChatResult
  > {
    if (!request.requireApproval) {
      const completed = await this.execute(request);
      return { status: "completed", ...completed };
    }

    return this.executeInternal(request, true);
  }

  async execute(request: ChatRequest): Promise<ChatServiceResult> {
    const outcome = await this.executeInternal(request, false);
    if (outcome.status !== "completed") {
      throw new Error("Unexpected pending approval when requireApproval is false");
    }
    const { status: _status, ...completed } = outcome;
    return completed;
  }

  private async executeInternal(
    request: ChatRequest,
    requireApproval: boolean,
  ): Promise<
    | ({ status: "completed" } & ChatServiceResult)
    | PendingApprovalChatResult
  > {
    const requestId = request.requestId?.trim() || randomUUID();
    if (request.strategy !== undefined &&
        (!routeName.safeParse(request.strategy).success || !this.dependencies.strategies.has(request.strategy))) {
      throw new UnknownStrategyError(request.strategy);
    }
    const conversationId =
      request.conversationId ?? (await this.dependencies.conversations.create());
    const history = await this.dependencies.conversations.lastMessages(
      conversationId,
      HISTORY_LIMIT,
    );

    if (!history) {
      throw new ConversationNotFoundError(conversationId);
    }

    const turnStarted = performance.now();
    const fallbackRoute =
      request.strategy !== undefined
        ? routeName.parse(request.strategy)
        : null;
    const recordExecutionError = async () => {
      try {
        await this.requests.save({
          requestId,
          conversationId,
          userId: request.userId,
          route: fallbackRoute,
          status: "error",
          createdAt: this.now().toISOString(),
          metrics: {
            llmCalls: 0,
            latencyMs: Math.max(0, Math.round(performance.now() - turnStarted)),
            historyMessages: history.length,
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
      } catch {
        // Preserve the primary domain/runtime failure if error recording also fails.
      }
    };

    let storedSummary: ConversationSummary | null = null;
    const summaryBatches: ConversationMessage[][] = [];
    try {
      storedSummary =
        await this.dependencies.conversations.getSummary(conversationId);
      let batchCursor = storedSummary?.summarizedThroughMessageId ?? 0;
      while (true) {
        const batch = await this.dependencies.conversations.summaryBatch(
          conversationId,
          batchCursor,
          HISTORY_LIMIT,
          SUMMARY_BATCH_SIZE,
        );
        if (batch.length !== SUMMARY_BATCH_SIZE) {
          break;
        }

        summaryBatches.push(batch);
        batchCursor = batch.at(-1)?.id ?? batchCursor;
      }
    } catch (error) {
      await recordExecutionError();
      throw new ConversationSummaryUnavailableError(error);
    }

    await this.dependencies.conversations.append(
      conversationId,
      "user",
      request.message,
    );

    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const error = new ChatTimeoutError();
        reject(error);
        controller.abort(error);
      }, this.timeoutMs);
    });

    try {
      let summary = storedSummary?.summary ?? null;
      let summarizedThroughMessageId =
        storedSummary?.summarizedThroughMessageId ?? 0;
      const summaryTrace: TraceEventDraft[] = [];
      const summaryPromptTokens: (number | null)[] = [];
      const { value: result, modelUsed } = await runWithModelTurn(
        async () => {
          for (const batch of summaryBatches) {
            let summarized: ConversationSummarizerResult;
            let batchFallbacks: FallbackTraceEventDraft[];
            try {
              ({ value: summarized, fallbackEvents: batchFallbacks } =
                await Promise.race([
                  runWithModelNode("context", () =>
                    this.dependencies.summarizer.summarize({
                      previousSummary: summary,
                      messages: batch,
                    }),
                  ),
                  timeout,
                ]));
            } catch (error) {
              if (
                error instanceof ChatTimeoutError ||
                error instanceof ModelUnavailableError
              ) {
                throw error;
              }
              throw new ConversationSummaryUnavailableError(error);
            }

            const summarizedThrough = batch.at(-1)?.id;
            if (summarizedThrough === undefined) {
              throw new ConversationSummaryUnavailableError(
                new Error("Conversation summary batch was empty"),
              );
            }

            summaryPromptTokens.push(summarized.promptTokens);
            let saved: boolean;
            try {
              saved = await this.dependencies.conversations.saveSummary({
                conversationId,
                expectedSummarizedThroughMessageId: summarizedThroughMessageId,
                summary: summarized.summary,
                summarizedThroughMessageId: summarizedThrough,
              });
            } catch (error) {
              throw new ConversationSummaryUnavailableError(error);
            }
            if (!saved) {
              let latestSummary: ConversationSummary | null;
              try {
                latestSummary =
                  await this.dependencies.conversations.getSummary(
                    conversationId,
                  );
              } catch (error) {
                throw new ConversationSummaryUnavailableError(error);
              }

              if (
                latestSummary &&
                latestSummary.summarizedThroughMessageId >= summarizedThrough
              ) {
                summary = latestSummary.summary;
                summarizedThroughMessageId =
                  latestSummary.summarizedThroughMessageId;
                continue;
              }

              throw new ConversationSummaryUnavailableError(
                new Error("Conversation summary checkpoint changed"),
              );
            }

            summary = summarized.summary;
            summarizedThroughMessageId = summarizedThrough;
            summaryTrace.push(...batchFallbacks, {
              node: "context",
              type: "summarize",
              messageCount: batch.length,
            });
          }

          let memories: MemoryMatch[];
          try {
            memories = await Promise.race([
              this.dependencies.memory.recall(request.userId, request.message),
              timeout,
            ]);
          } catch (error) {
            if (error instanceof ChatTimeoutError) {
              throw error;
            }
            throw new MemoryUnavailableError(error);
          }

          const forgetPreferenceTool =
            this.dependencies.forgetPreferenceToolFactory?.(
              request.userId,
              memories.map(({ id }) => id),
            );
          const strategyContext = forgetPreferenceTool
            ? { tools: [forgetPreferenceTool] }
            : undefined;
          return runWithApprovalGate(requireApproval, () =>
            Promise.race([
              this.graph.invoke(
                {
                  request: {
                    systemPrompt: conciseResponseGuidance,
                    summary,
                    history,
                    memories,
                    strategyContext,
                    message: request.message,
                    strategy: request.strategy,
                    reflect: request.reflect,
                    budgets: this.contextBudgets,
                  },
                },
                { signal: controller.signal },
              ),
              timeout,
            ]),
          );
        },
        this.dependencies.primaryModel ?? null,
      );
      const { result: graphResult, intercepted } = result;
      const trace = sequenceTraceEvents([...summaryTrace, ...graphResult.trace]);
      const metrics: ChatServiceResult["metrics"] = {
        ...graphResult.metrics,
        modelUsed: graphResult.metrics.modelUsed ?? modelUsed,
        llmCalls: graphResult.metrics.llmCalls + summaryPromptTokens.length,
        promptTokens: sumReportedInputTokens([
          graphResult.metrics.promptTokens,
          ...summaryPromptTokens,
        ]),
        historyMessages: history.length,
        contextBreakdown: graphResult.prepared.contextBreakdown,
      };

      const detectedMutation: InterceptedMutation | null =
        intercepted ??
        (() => {
          if (!requireApproval) {
            return null;
          }
          const actionEvent = trace.find(
            (
              event,
            ): event is Extract<(typeof trace)[number], { type: "action" }> =>
              event.type === "action" &&
              mutatingOpsToolNameSchema.safeParse(event.action.tool).success,
          );
          if (!actionEvent) {
            return null;
          }
          const toolName = mutatingOpsToolNameSchema.parse(
            actionEvent.action.tool,
          );
          return {
            tool: toolName,
            args: structuredClone(actionEvent.action.args),
            summary: buildMutationSummary(toolName, actionEvent.action.args),
          };
        })();

      if (requireApproval && detectedMutation) {
        const approvalId = randomUUID();
        await this.approvals.save({
          approvalId,
          requestId,
          conversationId,
          userId: request.userId,
          route: graphResult.route,
          tool: detectedMutation.tool,
          args: detectedMutation.args,
          summary: detectedMutation.summary,
          status: "pending",
          traceBeforeApproval: trace,
          metricsBeforeApproval: metrics,
          createdAt: this.now().toISOString(),
          decidedAt: null,
        });

        return {
          status: "pending_approval",
          approvalId,
          requestId,
          conversationId,
          action: {
            tool: detectedMutation.tool,
            summary: detectedMutation.summary,
            args: detectedMutation.args,
          },
        };
      }

      try {
        await this.requests.save({
          requestId,
          conversationId,
          userId: request.userId,
          route: graphResult.route,
          status: "ok",
          createdAt: this.now().toISOString(),
          metrics,
          trace,
        });
      } catch (error) {
        throw new RequestTracePersistenceError(error);
      }

      await this.dependencies.conversations.append(
        conversationId,
        "assistant",
        graphResult.answer,
      );

      this.logger.logTrace({ requestId, conversationId }, trace);

      const requestedForget = graphResult.trace.some(
        (event) =>
          event.type === "action" &&
          event.action.tool === "forget_preference",
      );
      const learningReflector = this.dependencies.learningReflector;
      if (learningReflector && !requestedForget) {
        void Promise.resolve()
          .then(() =>
            learningReflector.reflect(request.userId, request.message),
          )
          .catch(() => {
            console.error("Learning reflection failed");
          });
      }

      return {
        status: "completed",
        requestId,
        answer: graphResult.answer,
        trace,
        conversationId,
        metrics,
      };
    } catch (error) {
      if (!(error instanceof RequestTracePersistenceError)) {
        await recordExecutionError();
      }
      throw error;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }
}
