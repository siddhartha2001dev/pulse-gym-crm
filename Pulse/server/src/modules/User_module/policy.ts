import type { NextFunction, Request, Response } from "express";
import {
  hasPlatformPermission,
  hasTenantPermission,
  TENANT_ROLE_LEAST_PRIVILEGE_ORDER,
  TENANT_ROLE_PERMISSIONS,
  type PlatformPermission,
  type TenantPermission,
} from "../../common/security/permissions.js";
import { logSecurityEvent } from "../../common/security/securityLogger.js";
import { AppError } from "../../errors/AppError.js";
import type { PrismaClient, UserRole } from "../../generated/prisma/client.js";
import { authenticatedSessionContext } from "./auth/service.js";
import type { AuthContext, TenantMembershipContext, UserContext } from "./types.js";

declare module "express-serve-static-core" {
  interface Request {
    userContext?: UserContext;
    authContext?: AuthContext;
  }
}

function extractRequestedTenantId(request: Request): string | undefined {
  const paramTenant = request.params.organizationId;
  if (typeof paramTenant === "string" && paramTenant.trim()) {
    return paramTenant.trim();
  }
  const headerTenant = request.header("x-tenant-id");
  return headerTenant?.trim() || undefined;
}

function resolveEffectiveMembership(
  memberships: TenantMembershipContext[],
  organizationId: string,
  requestedRoleHeader?: string,
): { membership: TenantMembershipContext | null; invalidRequestedRole: boolean } {
  const orgMemberships = memberships.filter(
    (membership) => membership.organizationId === organizationId && membership.status === "ACTIVE",
  );
  if (orgMemberships.length === 0) {
    return { membership: null, invalidRequestedRole: false };
  }

  const requestedRole = requestedRoleHeader?.trim().toUpperCase() as UserRole | undefined;
  if (requestedRole) {
    const matched = orgMemberships.find((membership) => membership.role === requestedRole);
    return matched
      ? { membership: matched, invalidRequestedRole: false }
      : { membership: null, invalidRequestedRole: true };
  }

  if (orgMemberships.length === 1) {
    return { membership: orgMemberships[0] ?? null, invalidRequestedRole: false };
  }

  const sorted = [...orgMemberships].sort(
    (left, right) =>
      TENANT_ROLE_LEAST_PRIVILEGE_ORDER.indexOf(left.role) -
      TENANT_ROLE_LEAST_PRIVILEGE_ORDER.indexOf(right.role),
  );
  return { membership: sorted[0] ?? null, invalidRequestedRole: false };
}

/**
 * Layer 1 & 2: Verifies bearer HS256 JWT, active unrevoked session, and active user account.
 */
export function requireUser(database?: PrismaClient | null) {
  return async (request: Request, _response: Response, next: NextFunction): Promise<void> => {
    try {
      const db = database ?? request.db;
      if (!db) {
        next(
          new AppError(
            "Authentication is unavailable until the database is configured.",
            503,
            "DATABASE_UNAVAILABLE",
          ),
        );
        return;
      }

      const authenticated = await authenticatedSessionContext(db, request.header("authorization"));
      if (!authenticated) {
        next(new AppError("Authentication is required.", 401, "UNAUTHENTICATED"));
        return;
      }

      request.userContext = authenticated.context;
      request.authContext = {
        userId: authenticated.context.user.id,
        sessionId: authenticated.sessionId,
        platformRoles: authenticated.context.platformRoles,
        memberships: authenticated.context.memberships,
      };
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Layer 3: Restricts route access to users holding an active PLATFORM_ADMIN grant.
 */
export function requirePlatformAdmin() {
  return (request: Request, _response: Response, next: NextFunction): void => {
    const context = request.userContext;
    if (!context) {
      next(new AppError("Authentication is required.", 401, "UNAUTHENTICATED"));
      return;
    }

    if (!context.platformRoles.includes("PLATFORM_ADMIN")) {
      logSecurityEvent("AUTHORIZATION_DENIED", {
        actorUserId: context.user.id,
        sessionId: request.authContext?.sessionId,
        code: "PLATFORM_ACCESS_REQUIRED",
        route: request.originalUrl,
        method: request.method,
        ip: request.ip,
      });
      next(
        new AppError(
          "This account is not authorized for Pulse Control.",
          403,
          "PLATFORM_ACCESS_REQUIRED",
        ),
      );
      return;
    }

    next();
  };
}

/**
 * Layer 3 & 5: Verifies a platform-level permission from active platform role grants.
 */
export function requirePlatformPermission(permission: PlatformPermission) {
  return (request: Request, _response: Response, next: NextFunction): void => {
    const context = request.userContext;
    if (!context) {
      next(new AppError("Authentication is required.", 401, "UNAUTHENTICATED"));
      return;
    }

    if (!hasPlatformPermission(context.platformRoles, permission)) {
      logSecurityEvent("AUTHORIZATION_DENIED", {
        actorUserId: context.user.id,
        sessionId: request.authContext?.sessionId,
        code: "PLATFORM_PERMISSION_DENIED",
        route: request.originalUrl,
        method: request.method,
        ip: request.ip,
        outcome: permission,
      });
      next(
        new AppError(
          "You do not have platform permission to perform this action.",
          403,
          "PLATFORM_PERMISSION_DENIED",
        ),
      );
      return;
    }

    next();
  };
}

/**
 * Layer 4 & 7: Enforces active tenant membership, organization lifecycle state,
 * and deterministic single-role context resolution. Platform admins do NOT bypass tenant checks.
 */
export function requireTenantAccess() {
  return (request: Request, _response: Response, next: NextFunction): void => {
    const organizationId = extractRequestedTenantId(request);
    const context = request.userContext;
    if (!context || !organizationId) {
      next(new AppError("The requested resource was not found.", 404, "NOT_FOUND"));
      return;
    }

    if (context.suspendedOrganizationIds?.includes(organizationId)) {
      logSecurityEvent("AUTHORIZATION_DENIED", {
        actorUserId: context.user.id,
        organizationId,
        sessionId: request.authContext?.sessionId,
        code: "ORGANIZATION_SUSPENDED",
        route: request.originalUrl,
        method: request.method,
        ip: request.ip,
      });
      next(
        new AppError(
          "This gym organization is suspended. Contact your Master Admin.",
          403,
          "ORGANIZATION_SUSPENDED",
        ),
      );
      return;
    }

    const { membership, invalidRequestedRole } = resolveEffectiveMembership(
      context.memberships,
      organizationId,
      request.header("x-tenant-role"),
    );

    if (invalidRequestedRole) {
      logSecurityEvent("AUTHORIZATION_DENIED", {
        actorUserId: context.user.id,
        organizationId,
        sessionId: request.authContext?.sessionId,
        code: "TENANT_ACCESS_DENIED",
        route: request.originalUrl,
        method: request.method,
        ip: request.ip,
        outcome: "invalid_requested_role",
      });
      next(
        new AppError(
          "This account does not hold the requested role in this organization.",
          403,
          "TENANT_ACCESS_DENIED",
        ),
      );
      return;
    }

    if (!membership) {
      logSecurityEvent("AUTHORIZATION_DENIED", {
        actorUserId: context.user.id,
        organizationId,
        sessionId: request.authContext?.sessionId,
        code: "NOT_FOUND",
        route: request.originalUrl,
        method: request.method,
        ip: request.ip,
        outcome: "no_tenant_membership",
      });
      next(new AppError("The requested resource was not found.", 404, "NOT_FOUND"));
      return;
    }

    request.authContext = {
      userId: context.user.id,
      sessionId: request.authContext?.sessionId ?? "",
      platformRoles: context.platformRoles,
      memberships: context.memberships,
      effectiveTenantId: organizationId,
      effectiveMembership: membership,
      effectiveRole: membership.role,
      effectivePermissions: TENANT_ROLE_PERMISSIONS[membership.role],
    };

    next();
  };
}

/**
 * Layer 5: Enforces a tenant permission against the resolved effective tenant role.
 * Never allows platform admin bypass and never silently combines unrelated roles.
 */
export function requireTenantPermission(permission: TenantPermission) {
  return (request: Request, _response: Response, next: NextFunction): void => {
    const context = request.userContext;
    if (!context) {
      next(new AppError("Authentication is required.", 401, "UNAUTHENTICATED"));
      return;
    }

    const organizationId =
      request.authContext?.effectiveTenantId ?? extractRequestedTenantId(request);
    let effectiveMembership = request.authContext?.effectiveMembership;

    if (!effectiveMembership && organizationId) {
      const resolved = resolveEffectiveMembership(
        context.memberships,
        organizationId,
        request.header("x-tenant-role"),
      );
      if (resolved.invalidRequestedRole) {
        next(
          new AppError(
            "This account does not hold the requested role in this organization.",
            403,
            "TENANT_ACCESS_DENIED",
          ),
        );
        return;
      }
      effectiveMembership = resolved.membership ?? undefined;
    }

    if (!effectiveMembership || !hasTenantPermission(effectiveMembership.role, permission)) {
      logSecurityEvent("AUTHORIZATION_DENIED", {
        actorUserId: context.user.id,
        organizationId,
        sessionId: request.authContext?.sessionId,
        code: "FORBIDDEN",
        route: request.originalUrl,
        method: request.method,
        ip: request.ip,
        outcome: permission,
      });
      next(new AppError("You do not have permission to perform this action.", 403, "FORBIDDEN"));
      return;
    }

    next();
  };
}

/**
 * Backward-compatible alias for `requireTenantPermission`.
 */
export const requirePermission = requireTenantPermission;

/**
 * Extracts the authenticated UserContext attached by `requireUser`, or throws 401.
 */
export function getAuthenticatedActor(request: Request): UserContext {
  if (!request.userContext) {
    throw new AppError("Authentication is required.", 401, "UNAUTHENTICATED");
  }
  return request.userContext;
}

/**
 * Extracts the resolved tenant AuthContext attached by `requireTenantAccess`, or throws 403.
 */
export function getTenantAuthContext(request: Request): AuthContext & {
  effectiveTenantId: string;
  effectiveMembership: TenantMembershipContext;
  effectiveRole: UserRole;
} {
  const auth = request.authContext;
  if (!auth?.effectiveTenantId || !auth.effectiveMembership || !auth.effectiveRole) {
    throw new AppError("Tenant authorization context is missing.", 403, "TENANT_ACCESS_DENIED");
  }
  return auth as AuthContext & {
    effectiveTenantId: string;
    effectiveMembership: TenantMembershipContext;
    effectiveRole: UserRole;
  };
}
