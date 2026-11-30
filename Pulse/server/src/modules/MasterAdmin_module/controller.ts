import type { NextFunction, Request, Response } from "express";
import { getRequiredDatabase } from "../../middlewares/databaseContext.js";
import { getAuthenticatedActor } from "../User_module/index.js";
import * as masterAdminService from "./service.js";

/**
 * Returns the verified Pulse Control (Master Admin) identity, role, permissions, and capabilities.
 */
export async function getMasterAdminContext(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const database = getRequiredDatabase(request);
    const actor = getAuthenticatedActor(request);
    const context = await masterAdminService.getMasterAdminContext(database, actor.user.id);

    response.status(200).json({
      success: true,
      message: "Master admin context retrieved successfully.",
      data: context,
    });
  } catch (error) {
    next(error);
  }
}
