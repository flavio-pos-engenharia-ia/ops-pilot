import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { z } from "zod";
import type {
  ChatService,
  ChatServiceResult,
  ContextBreakdown,
} from "../services/chat-service.js";

export interface PublicChatMetrics {
  llmCalls: number;
  latencySeconds: number;
  historyMessages: number;
  promptTokens: number | null;
  modelUsed: string | null;
  contextBreakdown: ContextBreakdown;
}

export function toPublicChatMetrics(
  metrics: ChatServiceResult["metrics"],
): PublicChatMetrics {
  return {
    llmCalls: metrics.llmCalls,
    latencySeconds: Number((metrics.latencyMs / 1_000).toFixed(3)),
    historyMessages: metrics.historyMessages,
    promptTokens: metrics.promptTokens,
    modelUsed: metrics.modelUsed,
    contextBreakdown: { ...metrics.contextBreakdown },
  };
}

const chatRequestSchema = z.object({
  message: z.string().trim().min(1),
  userId: z.string().trim().min(1),
  conversationId: z.string().trim().min(1).optional(),
  strategy: z.string().optional(),
  reflect: z.boolean().optional(),
  includeTrace: z.boolean().default(false),
  requireApproval: z.boolean().default(false),
});

export function createChatController(service: ChatService): RequestHandler {
  return async (request, response, next) => {
    const assignedRequestId =
      typeof response.locals.requestId === "string" &&
      response.locals.requestId.trim().length > 0
        ? response.locals.requestId.trim()
        : randomUUID();
    response.locals.requestId = assignedRequestId;
    response.set("X-Request-Id", assignedRequestId);

    const parsedRequest = chatRequestSchema.safeParse(request.body);

    if (!parsedRequest.success) {
      response.status(400).json({ issues: parsedRequest.error.issues });
      return;
    }

    try {
      const { includeTrace, requireApproval, ...chatRequest } =
        parsedRequest.data;

      if (requireApproval) {
        const outcome = await service.executeWithApproval({
          ...chatRequest,
          requestId: assignedRequestId,
          requireApproval: true,
        });
        response.set("X-Request-Id", outcome.requestId);

        if (outcome.status === "pending_approval") {
          response.status(202).json({
            status: "pending_approval",
            approvalId: outcome.approvalId,
            requestId: outcome.requestId,
            conversationId: outcome.conversationId,
            action: outcome.action,
          });
          return;
        }

        response.status(200).json({
          requestId: outcome.requestId,
          conversationId: outcome.conversationId,
          answer: outcome.answer,
          metrics: toPublicChatMetrics(outcome.metrics),
          ...(includeTrace ? { trace: outcome.trace } : {}),
        });
        return;
      }

      const result = await service.execute({
        ...chatRequest,
        requestId: assignedRequestId,
      });
      response.set("X-Request-Id", result.requestId);
      response.status(200).json({
        requestId: result.requestId,
        conversationId: result.conversationId,
        answer: result.answer,
        metrics: toPublicChatMetrics(result.metrics),
        ...(includeTrace ? { trace: result.trace } : {}),
      });
    } catch (error) {
      next(error);
    }
  };
}
