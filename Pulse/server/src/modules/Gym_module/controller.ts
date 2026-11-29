import type { NextFunction, Request, Response } from "express";
import { getRequiredDatabase } from "../../middlewares/databaseContext.js";
import { extractRequestAuditContext } from "../../middlewares/requestContext.js";
import { getValidatedBody, getValidatedParams } from "../../middlewares/validateRequest.js";
import { refreshCookie } from "../User_module/auth/service.js";
import { serializeSession } from "../User_module/controller.js";
import { getAuthenticatedActor } from "../User_module/policy.js";
import * as gymService from "./service.js";
import type {
  AcceptGymInvitationInput,
  CreateGymInput,
  GymOrganizationParams,
  UpdateGymInput,
} from "./types.js";

function actorAuditContext(req: Request) {
  const actor = getAuthenticatedActor(req);
  return {
    userId: actor.user.id,
    displayName: `${actor.user.firstName} ${actor.user.lastName}`,
    ...extractRequestAuditContext(req),
  };
}

/**
 * Lists all gym organizations and their latest provisioning invitation summary.
 */
export const getAllGyms = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Obtain database context
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const gyms = await gymService.listGyms(database);

    // 3. Return success response
    res.status(200).json({ data: gyms });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Provisions a new gym tenant and issues its initial Super Admin invitation.
 */
export const createGym = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // 1. Extract validated request body, actor, and database context
    const requestData = getValidatedBody<CreateGymInput>(req);
    const actor = getAuthenticatedActor(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const gym = await gymService.provisionGym(
      database,
      requestData,
      actor.user.id,
      actorAuditContext(req),
    );

    // 3. Return success response
    res.status(201).json({ data: gym });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Updates a gym's name, slug, or lifecycle status.
 */
export const updateGym = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // 1. Extract validated request parameters, body, and database context
    const { organizationId } = getValidatedParams<GymOrganizationParams>(req);
    const requestData = getValidatedBody<UpdateGymInput>(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const organization = await gymService.updateGym(
      database,
      organizationId,
      requestData,
      actorAuditContext(req),
    );

    // 3. Return success response
    res.status(200).json({ data: organization });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Archives a gym organization, revoking pending invitations and deactivating memberships.
 */
export const archiveGym = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated request parameters and database context
    const { organizationId } = getValidatedParams<GymOrganizationParams>(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const organization = await gymService.archiveGym(
      database,
      organizationId,
      actorAuditContext(req),
    );

    // 3. Return success response
    res.status(200).json({ data: organization });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Rotates and resends the pending Super Admin provisioning invitation for a gym.
 */
export const resendGymInvitation = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated request parameters, actor, and database context
    const { organizationId } = getValidatedParams<GymOrganizationParams>(req);
    const actor = getAuthenticatedActor(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const result = await gymService.resendGymInvitation(
      database,
      organizationId,
      actor.user.id,
      actorAuditContext(req),
    );

    // 3. Return success response
    res.status(200).json({ data: result });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Accepts a gym provisioning, trainer, or member invitation and starts a session.
 */
export const acceptGymInvitation = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated request body and database context
    const requestData = getValidatedBody<AcceptGymInvitationInput>(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const result = await gymService.acceptInvitation(
      database,
      requestData,
      extractRequestAuditContext(req),
    );

    // 3. Return success response with refresh cookie
    res
      .status(200)
      .setHeader("Set-Cookie", refreshCookie(result.session.refreshToken))
      .json({
        data: {
          ...serializeSession(result.session),
          organizationId: result.organizationId,
          organizationSlug: result.organizationSlug,
          role: result.role,
        },
      });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};
