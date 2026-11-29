import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { attachDatabase, requireDatabase } from "../../middlewares/databaseContext.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  requireTenantAccess,
  requireTenantPermission,
  requireUser,
} from "../User_module/policy.js";
import { inviteTrainer, listTrainers, updateTrainer } from "./controller.js";
import { createTrainerSchema, listTrainersSchema, updateTrainerSchema } from "./schema.js";

const TRAINER_UNAVAILABLE_MESSAGE =
  "Trainer management is unavailable until the database is configured.";

const requireTrainerTenant = [
  requireDatabase(TRAINER_UNAVAILABLE_MESSAGE),
  requireUser(),
  requireTenantAccess(),
];

export function createTrainerRoutes(database: PrismaClient | null): Router {
  const router = Router();
  router.use(attachDatabase(database));

  router.get(
    "/:organizationId/trainers",
    ...requireTrainerTenant,
    requireTenantPermission("staff.manage"),
    validateRequest(listTrainersSchema),
    listTrainers,
  );
  router.post(
    "/:organizationId/trainers",
    ...requireTrainerTenant,
    requireTenantPermission("staff.manage"),
    validateRequest(createTrainerSchema),
    inviteTrainer,
  );
  router.patch(
    "/:organizationId/trainers/:trainerId",
    ...requireTrainerTenant,
    requireTenantPermission("staff.manage"),
    validateRequest(updateTrainerSchema),
    updateTrainer,
  );

  return router;
}
