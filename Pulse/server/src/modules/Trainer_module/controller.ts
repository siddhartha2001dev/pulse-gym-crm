import type { NextFunction, Request, Response } from "express";
import { getRequiredDatabase } from "../../middlewares/databaseContext.js";
import { extractRequestAuditContext } from "../../middlewares/requestContext.js";
import { getValidatedBody, getValidatedParams } from "../../middlewares/validateRequest.js";
import { getAuthenticatedActor, getTenantAuthContext } from "../User_module/policy.js";
import * as trainerService from "./service.js";
import type {
  CreateTrainerInput,
  TrainerOrganizationParams,
  TrainerParams,
  UpdateTrainerInput,
} from "./types.js";

/**
 * Lists all active/deactivated trainers and pending trainer invitations for a gym.
 */
export const listTrainers = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated request parameters, tenant role scope, and database context
    const { organizationId } = getValidatedParams<TrainerOrganizationParams>(req);
    const tenantAuth = getTenantAuthContext(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const trainers = await trainerService.listGymTrainers(
      database,
      organizationId,
      tenantAuth.effectiveRole,
    );

    // 3. Return success response
    res.status(200).json({ data: trainers });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Creates a pending trainer invitation for the target gym organization.
 */
export const inviteTrainer = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated request parameters, body, actor, and database context
    const { organizationId } = getValidatedParams<TrainerOrganizationParams>(req);
    const requestData = getValidatedBody<CreateTrainerInput>(req);
    const actor = getAuthenticatedActor(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const result = await trainerService.createGymTrainer(
      database,
      organizationId,
      actor.user.id,
      requestData,
      {
        displayName: `${actor.user.firstName} ${actor.user.lastName}`,
        ...extractRequestAuditContext(req),
      },
    );

    // 3. Return success response
    res.status(201).json({ data: result });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Updates a trainer profile and synchronizes membership status when changed.
 */
export const updateTrainer = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated request parameters, body, actor, and database context
    const { organizationId, trainerId } = getValidatedParams<TrainerParams>(req);
    const requestData = getValidatedBody<UpdateTrainerInput>(req);
    const actor = getAuthenticatedActor(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const updatedTrainer = await trainerService.updateGymTrainer(
      database,
      organizationId,
      actor.user.id,
      trainerId,
      requestData,
      {
        displayName: `${actor.user.firstName} ${actor.user.lastName}`,
        ...extractRequestAuditContext(req),
      },
    );

    // 3. Return success response
    res.status(200).json({ data: updatedTrainer });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};
