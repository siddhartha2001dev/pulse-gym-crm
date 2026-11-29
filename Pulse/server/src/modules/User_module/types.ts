import type { OrganizationStatus, PlatformRole, UserRole } from "../../generated/prisma/client.js";
import type { TenantPermission } from "../../common/security/permissions.js";

export type UserView = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
};

export type TenantMembershipContext = {
  id: string;
  organizationId: string;
  organizationSlug: string | null;
  organizationName: string;
  organizationStatus?: OrganizationStatus;
  role: UserRole;
  status: string;
};

export type UserContext = {
  user: UserView;
  memberships: TenantMembershipContext[];
  platformRoles: PlatformRole[];
  suspendedOrganizationIds?: string[];
};

export interface AuthContext {
  userId: string;
  sessionId: string;
  platformRoles: PlatformRole[];
  memberships: TenantMembershipContext[];
  effectiveTenantId?: string;
  effectiveMembership?: TenantMembershipContext;
  effectiveRole?: UserRole;
  effectivePermissions?: ReadonlySet<TenantPermission>;
}

export type RegisterInput = {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  organizationName: string;
};

export type LoginInput = {
  email: string;
  password: string;
  portal?: "platform" | "gym";
  gymAddress?: string;
};

export type UserSession = {
  accessToken: string;
  refreshToken: string;
  context: UserContext;
  rotated?: boolean;
};
