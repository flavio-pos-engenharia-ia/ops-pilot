import type { RequestHandler } from "express";
import { z } from "zod";
import {
  sinceWindowSchema,
  type StatsService,
} from "../services/stats-service.js";

const getStatsQuerySchema = z.object({
  since: sinceWindowSchema.default("24h"),
});

export function createGetStatsController(service: StatsService): RequestHandler {
  return async (request, response, next) => {
    const parsedQuery = getStatsQuerySchema.safeParse(request.query);

    if (!parsedQuery.success) {
      response.status(400).json({ issues: parsedQuery.error.issues });
      return;
    }

    try {
      const report = await service.getStats(parsedQuery.data.since);
      response.status(200).json(report);
    } catch (error) {
      next(error);
    }
  };
}
