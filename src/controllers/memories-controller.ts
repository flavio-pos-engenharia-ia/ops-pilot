import type { RequestHandler } from "express";
import { z } from "zod";
import type { MemoryService } from "../services/memory-service.js";

const rememberRequestSchema = z.object({
  userId: z.string().trim().min(1),
  fact: z.string().trim().min(1),
});

export function createRememberMemoryController(
  service: MemoryService,
): RequestHandler {
  return async (request, response, next) => {
    const parsedRequest = rememberRequestSchema.safeParse(request.body);

    if (!parsedRequest.success) {
      response.status(400).json({ issues: parsedRequest.error.issues });
      return;
    }

    try {
      const remembered = await service.remember(
        parsedRequest.data.userId,
        parsedRequest.data.fact,
      );
      response.status(remembered ? 201 : 200).json({ remembered });
    } catch (error) {
      next(error);
    }
  };
}
