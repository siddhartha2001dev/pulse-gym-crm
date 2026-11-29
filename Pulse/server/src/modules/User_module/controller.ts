import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../errors/AppError.js";
import { getRequiredDatabase } from "../../middlewares/databaseContext.js";
import { extractRequestAuditContext } from "../../middlewares/requestContext.js";
import { getValidatedBody } from "../../middlewares/validateRequest.js";
import * as authService from "./auth/service.js";
import { getAuthenticatedActor } from "./policy.js";
import type { LoginInput, RegisterInput, UserSession } from "./types.js";

/**
 * Registers a new user and initial gym organization, issuing an authenticated session.
 */
export const registerUser = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated request body and database context
    const requestData = getValidatedBody<RegisterInput>(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const session = await authService.registerUser(
      database,
      requestData,
      extractRequestAuditContext(req),
    );

    // 3. Return success response with refresh cookie
    res
      .status(201)
      .setHeader("Set-Cookie", authService.refreshCookie(session.refreshToken))
      .json({ data: serializeSession(session) });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Authenticates an existing user for either Pulse Control or a gym workspace.
 */
export const loginUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // 1. Extract validated request body and database context
    const requestData = getValidatedBody<LoginInput>(req);
    const database = getRequiredDatabase(req);

    // 2. Execute business operation
    const session = await authService.loginUser(
      database,
      requestData,
      extractRequestAuditContext(req),
    );

    // 3. Return success response with refresh cookie
    res
      .status(200)
      .setHeader("Set-Cookie", authService.refreshCookie(session.refreshToken))
      .json({ data: serializeSession(session) });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Refreshes an active session using the HttpOnly refresh token cookie, rotating tokens safely.
 */
export const refreshUserSession = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract refresh cookie and database context
    const database = getRequiredDatabase(req);
    const token = authService.readRefreshToken(req.header("cookie"));
    if (!token) {
      throw new AppError("Your session has expired.", 401, "SESSION_EXPIRED");
    }

    // 2. Execute business operation
    const session = await authService.refreshUserSession(
      database,
      token,
      extractRequestAuditContext(req),
    );

    // 3. Rotate HttpOnly cookie when a new refresh token was issued
    if (session.rotated !== false) {
      res.setHeader("Set-Cookie", authService.refreshCookie(session.refreshToken));
    }

    // 4. Return success response
    res.status(200).json({ data: serializeSession(session) });
  } catch (error) {
    // 5. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Revokes the current refresh session if present and clears the session cookie.
 */
export const logoutUser = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract optional database context and refresh cookie
    const database = req.db ?? null;
    const token = authService.readRefreshToken(req.header("cookie"));

    // 2. Revoke session in database when configured
    if (database && token) {
      await authService.logoutUser(database, token, extractRequestAuditContext(req));
    }

    // 3. Clear refresh cookie and return 204 without a response body
    res.setHeader("Set-Cookie", authService.clearedRefreshCookie()).status(204).end();
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Returns the authenticated user's identity, tenant memberships, and platform roles.
 */
export const getCurrentUser = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Obtain authenticated actor context
    const actor = getAuthenticatedActor(req);

    // 2. Return success response
    res.status(200).json({
      data: {
        user: actor.user,
        contexts: actor.memberships,
        platformRoles: actor.platformRoles,
      },
    });
  } catch (error) {
    // 3. Forward error to centralized middleware
    next(error);
  }
};

export function serializeSession(session: UserSession) {
  return {
    accessToken: session.accessToken,
    user: session.context.user,
    contexts: session.context.memberships.map((membership) => ({
      id: membership.id,
      organizationId: membership.organizationId,
      organizationSlug: membership.organizationSlug,
      organizationName: membership.organizationName,
      role: membership.role,
      status: membership.status,
    })),
    platformRoles: session.context.platformRoles,
  };
}
