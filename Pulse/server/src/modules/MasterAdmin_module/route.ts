import { Router } from "express";
import { createPlatformCacheRoutes } from "../../common/cache/index.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { attachDatabase, requireDatabase } from "../../middlewares/databaseContext.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import { createPlatformAuditRoutes } from "../Audit_module/index.js";
import { createPlatformGymRoutes } from "../Gym_module/index.js";
import {
  requirePlatformAdmin,
  requirePlatformPermission,
  requireUser,
} from "../User_module/index.js";
import { getMasterAdminContext } from "./controller.js";
import { getMasterAdminContextSchema } from "./schema.js";

const PLATFORM_UNAVAILABLE_MESSAGE =
  "Pulse Control is unavailable until the database is configured.";

/**
 * Composes all Pulse Control (`/api/v1/platform/*`) endpoints under MasterAdmin_module
 * while delegating specialized domain sub-routers to Gym_module, Audit_module, and common/cache.
 */
export function createMasterAdminRoutes(database: PrismaClient | null): Router {
  const router = Router();
  router.use(attachDatabase(database));

  router.get(
    "/me",
    requireDatabase(PLATFORM_UNAVAILABLE_MESSAGE),
    requireUser(),
    requirePlatformAdmin(),
    requirePlatformPermission("platform.dashboard.read"),
    validateRequest(getMasterAdminContextSchema),
    getMasterAdminContext,
  );

  router.use("/gyms", createPlatformGymRoutes(database));
  router.use("/audit-logs", createPlatformAuditRoutes(database));
  router.use("/cache", createPlatformCacheRoutes(database));

  return router;
}
