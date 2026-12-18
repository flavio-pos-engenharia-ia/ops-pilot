import type { RequestHandler } from "express";
import { z } from "zod";
import type { ApprovalService } from "../services/approval-service.js";
import { toPublicChatMetrics } from "./chat-controller.js";

const approvalParamsSchema = z.object({
  id: z.string().trim().min(1),
});

const approvalDecisionBodySchema = z.object({
  decision: z.enum(["approve", "deny"]),
  userId: z.string().trim().min(1),
  includeTrace: z.boolean().default(false),
});

export function createDecideApprovalController(
  service: ApprovalService,
): RequestHandler {
  return async (request, response, next) => {
    const parsedParams = approvalParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      response.status(400).json({ issues: parsedParams.error.issues });
      return;
    }

    const parsedBody = approvalDecisionBodySchema.safeParse(request.body);
    if (!parsedBody.success) {
      response.status(400).json({ issues: parsedBody.error.issues });
      return;
    }

    try {
      const outcome = await service.decide({
        approvalId: parsedParams.data.id,
        userId: parsedBody.data.userId,
        decision: parsedBody.data.decision,
      });
      response.set("X-Request-Id", outcome.requestId);
      response.status(200).json({
        status: outcome.status,
        approvalId: outcome.approvalId,
        requestId: outcome.requestId,
        conversationId: outcome.conversationId,
        answer: outcome.answer,
        metrics: toPublicChatMetrics(outcome.metrics),
        ...(parsedBody.data.includeTrace ? { trace: outcome.trace } : {}),
      });
    } catch (error) {
      next(error);
    }
  };
}
