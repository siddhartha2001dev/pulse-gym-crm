import { hasPlatformPermission, hasTenantPermission } from "../../common/security/permissions.js";
import { AppError } from "../../errors/AppError.js";
import type { AuthContext } from "../User_module/types.js";

/**
 * Verifies that the authenticated actor holds platform-level audit read permission.
 */
export function assertPlatformAuditAccess(actor: AuthContext): void {
  if (!actor.platformRoles.includes("PLATFORM_ADMIN")) {
    throw new AppError(
      "This account is not authorized for Pulse Control.",
      403,
      "PLATFORM_ACCESS_REQUIRED",
    );
  }
  if (!hasPlatformPermission(actor.platformRoles, "platform.audit.read")) {
    throw new AppError(
      "You do not have platform permission to view audit logs.",
      403,
      "PLATFORM_PERMISSION_DENIED",
    );
  }
}

/**
 * Verifies that the authenticated actor holds active tenant audit read permission
 * for the specified organization.
 */
export function assertTenantAuditAccess(actor: AuthContext, organizationId: string): void {
  if (
    actor.effectiveTenantId !== organizationId ||
    !actor.effectiveRole ||
    !hasTenantPermission(actor.effectiveRole, "audit.read")
  ) {
    throw new AppError(
      "You do not have permission to view audit logs for this organization.",
      403,
      "FORBIDDEN",
    );
  }
}
