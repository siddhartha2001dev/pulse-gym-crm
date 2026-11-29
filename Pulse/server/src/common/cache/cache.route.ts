import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { attachDatabase, requireDatabase } from "../../middlewares/databaseContext.js";
import {
  requirePlatformAdmin,
  requirePlatformPermission,
  requireUser,
} from "../../modules/User_module/policy.js";
import { getPlatformCacheMetrics } from "./cache.controller.js";

const CACHE_UNAVAILABLE_MESSAGE = "Cache metrics are unavailable until the database is configured.";

export function createPlatformCacheRoutes(database: PrismaClient | null): Router {
  const router = Router();
  router.use(attachDatabase(database));
  router.use(
    requireDatabase(CACHE_UNAVAILABLE_MESSAGE),
    requireUser(),
    requirePlatformAdmin(),
    requirePlatformPermission("platform.settings.read"),
  );

  router.get("/metrics", getPlatformCacheMetrics);

  return router;
}
