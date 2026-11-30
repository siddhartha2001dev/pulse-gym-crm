import type { NextFunction, Request, Response } from "express";
import { getRedisHealth } from "../../infrastructure/redis/redis.health.js";
import { cacheService } from "./cache.service.js";

export async function getPlatformCacheMetrics(
  _request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const [health, metrics] = await Promise.all([
      getRedisHealth(true),
      Promise.resolve(cacheService.getMetricsSnapshot()),
    ]);

    response.status(200).json({
      data: {
        health,
        metrics,
      },
    });
  } catch (error) {
    next(error);
  }
}
