import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { attachDatabase, requireDatabase } from "../../middlewares/databaseContext.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  requirePlatformAdmin,
  requirePlatformPermission,
  requireUser,
} from "../User_module/policy.js";
import {
  getPlatformAuditFilterOptions,
  getPlatformAuditLogById,
  getPlatformAuditLogs,
} from "./controller.js";
import { getPlatformAuditLogDetailSchema, getPlatformAuditLogsSchema } from "./schema.js";

const AUDIT_UNAVAILABLE_MESSAGE = "Audit logs are unavailable until the database is configured.";

export function createPlatformAuditRoutes(database: PrismaClient | null): Router {
  const router = Router();
  router.use(attachDatabase(database));
  router.use(
    requireDatabase(AUDIT_UNAVAILABLE_MESSAGE),
    requireUser(),
    requirePlatformAdmin(),
    requirePlatformPermission("platform.audit.read"),
  );

  // Register static filter-options route before dynamic :auditLogId route.
  router.get("/filter-options", getPlatformAuditFilterOptions);
  router.get("/", validateRequest(getPlatformAuditLogsSchema), getPlatformAuditLogs);
  router.get(
    "/:auditLogId",
    validateRequest(getPlatformAuditLogDetailSchema),
    getPlatformAuditLogById,
  );

  return router;
}
