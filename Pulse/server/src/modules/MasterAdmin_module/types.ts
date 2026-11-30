import type { PlatformPermission } from "../../common/security/permissions.js";
import type { PlatformRole } from "../../generated/prisma/client.js";

export interface MasterAdminCapabilities {
  canManageGyms: boolean;
  canInviteGyms: boolean;
  canArchiveGyms: boolean;
  canReadAuditLogs: boolean;
  canReadCacheMetrics: boolean;
}

export interface MasterAdminContextDto {
  id: string;
  displayName: string;
  firstName: string;
  lastName: string;
  email: string;
  isActive: boolean;
  role: PlatformRole;
  roles: PlatformRole[];
  permissions: PlatformPermission[];
  capabilities: MasterAdminCapabilities;
}
