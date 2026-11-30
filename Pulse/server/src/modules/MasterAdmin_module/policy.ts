import {
  PLATFORM_ROLE_PERMISSIONS,
  hasPlatformPermission,
  type PlatformPermission,
} from "../../common/security/permissions.js";
import { AppError } from "../../errors/AppError.js";
import type { PlatformRole } from "../../generated/prisma/client.js";
import type { UserContext } from "../User_module/index.js";
import type { MasterAdminCapabilities } from "./types.js";

export function assertPlatformAdminActor(context: UserContext): void {
  if (!context.platformRoles.includes("PLATFORM_ADMIN")) {
    throw new AppError(
      "This account is not authorized for Pulse Control.",
      403,
      "PLATFORM_ACCESS_REQUIRED",
    );
  }
}

export function assertPlatformPermission(
  context: UserContext,
  permission: PlatformPermission,
): void {
  assertPlatformAdminActor(context);
  if (!hasPlatformPermission(context.platformRoles, permission)) {
    throw new AppError(
      "You do not have platform permission to perform this action.",
      403,
      "PLATFORM_PERMISSION_DENIED",
    );
  }
}

export function resolvePlatformPermissions(
  platformRoles: readonly PlatformRole[],
): PlatformPermission[] {
  const permissionSet = new Set<PlatformPermission>();
  for (const role of platformRoles) {
    const granted = PLATFORM_ROLE_PERMISSIONS[role];
    if (!granted) {
      continue;
    }
    for (const permission of granted) {
      permissionSet.add(permission);
    }
  }
  return Array.from(permissionSet).sort();
}

export function resolvePlatformCapabilities(
  permissions: readonly PlatformPermission[],
): MasterAdminCapabilities {
  const permissionSet = new Set<PlatformPermission>(permissions);
  return {
    canManageGyms: permissionSet.has("platform.gym.manage"),
    canInviteGyms: permissionSet.has("platform.gym.invite"),
    canArchiveGyms: permissionSet.has("platform.gym.archive"),
    canReadAuditLogs: permissionSet.has("platform.audit.read"),
    canReadCacheMetrics: permissionSet.has("platform.settings.read"),
  };
}
