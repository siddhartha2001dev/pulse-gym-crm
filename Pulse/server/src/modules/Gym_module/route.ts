import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { attachDatabase, requireDatabase } from "../../middlewares/databaseContext.js";
import { createAuthRateLimiters } from "../../middlewares/rateLimiter.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  requirePlatformAdmin,
  requirePlatformPermission,
  requireUser,
} from "../User_module/policy.js";
import {
  acceptGymInvitation,
  archiveGym,
  createGym,
  getAllGyms,
  resendGymInvitation,
  updateGym,
} from "./controller.js";
import {
  acceptGymInvitationSchema,
  createGymSchema,
  organizationIdParamSchema,
  updateGymSchema,
} from "./schema.js";

const GYM_UNAVAILABLE_MESSAGE = "Gym provisioning is unavailable until the database is configured.";

export function createPlatformGymRoutes(database: PrismaClient | null): Router {
  const router = Router();
  router.use(attachDatabase(database));
  router.use(requireDatabase(GYM_UNAVAILABLE_MESSAGE), requireUser(), requirePlatformAdmin());

  router.get("/", requirePlatformPermission("platform.gym.read"), getAllGyms);
  router.post(
    "/",
    requirePlatformPermission("platform.gym.create"),
    validateRequest(createGymSchema),
    createGym,
  );
  router.patch(
    "/:organizationId",
    requirePlatformPermission("platform.gym.manage"),
    validateRequest(updateGymSchema),
    updateGym,
  );
  router.delete(
    "/:organizationId",
    requirePlatformPermission("platform.gym.archive"),
    validateRequest(organizationIdParamSchema),
    archiveGym,
  );
  router.post(
    "/:organizationId/invitation/resend",
    requirePlatformPermission("platform.gym.invite"),
    validateRequest(organizationIdParamSchema),
    resendGymInvitation,
  );

  return router;
}

export function createGymInvitationRoutes(database: PrismaClient | null): Router {
  const router = Router();
  const limiters = createAuthRateLimiters();
  router.use(attachDatabase(database));

  router.post(
    "/accept",
    limiters.invitationLimiter,
    requireDatabase(GYM_UNAVAILABLE_MESSAGE),
    validateRequest(acceptGymInvitationSchema),
    acceptGymInvitation,
  );

  return router;
}
