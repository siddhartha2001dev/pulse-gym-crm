import type { NextFunction, Request, Response } from "express";
import { getRequiredDatabase } from "../../middlewares/databaseContext.js";
import { extractRequestAuditContext } from "../../middlewares/requestContext.js";
import { getValidatedBody, getValidatedParams } from "../../middlewares/validateRequest.js";
import { getAuthenticatedActor, getTenantAuthContext } from "../User_module/policy.js";
import * as memberService from "./service.js";
import type {
  CreateMemberInput,
  MemberOrganizationParams,
  MemberParams,
  UpdateMemberInput,
} from "./types.js";

/**
 * Lists all members belonging to the target gym organization.
 */
export const listMembers = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated request parameters, tenant role scope, and database context
    const { organizationId } = getValidatedParams<MemberOrganizationParams>(req);
    const tenantAuth = getTenantAuthContext(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const members = await memberService.listGymMembers(
      database,
      organizationId,
      tenantAuth.effectiveRole,
    );

    // 3. Return success response
    res.status(200).json({ data: members });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Creates a new member record in the target gym and optionally sends an invite.
 */
export const createMember = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated request parameters, body, actor, and database context
    const { organizationId } = getValidatedParams<MemberOrganizationParams>(req);
    const requestData = getValidatedBody<CreateMemberInput>(req);
    const actor = getAuthenticatedActor(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const result = await memberService.createGymMember(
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
 * Updates an existing member record within the target gym organization.
 */
export const updateMember = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated request parameters, body, actor, and database context
    const { organizationId, memberId } = getValidatedParams<MemberParams>(req);
    const requestData = getValidatedBody<UpdateMemberInput>(req);
    const actor = getAuthenticatedActor(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const updatedMember = await memberService.updateGymMember(
      database,
      organizationId,
      actor.user.id,
      memberId,
      requestData,
      {
        displayName: `${actor.user.firstName} ${actor.user.lastName}`,
        ...extractRequestAuditContext(req),
      },
    );

    // 3. Return success response
    res.status(200).json({ data: updatedMember });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};
