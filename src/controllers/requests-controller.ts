import type { RequestHandler } from "express";
import { z } from "zod";
import type { RequestService } from "../services/request-service.js";
import { toPublicChatMetrics } from "./chat-controller.js";

const getRequestParamsSchema = z.object({
  id: z.string().trim().min(1),
});

export function createGetRequestController(
  service: RequestService,
): RequestHandler {
  return async (request, response, next) => {
    const parsedParams = getRequestParamsSchema.safeParse(request.params);

    if (!parsedParams.success) {
      response.status(400).json({ issues: parsedParams.error.issues });
      return;
    }

    try {
      const record = await service.getById(parsedParams.data.id);
      response.status(200).json({
        requestId: record.requestId,
        conversationId: record.conversationId,
        userId: record.userId,
        route: record.route,
        status: record.status,
        createdAt: record.createdAt,
        metrics: toPublicChatMetrics(record.metrics),
        trace: record.trace,
      });
    } catch (error) {
      next(error);
    }
  };
}
