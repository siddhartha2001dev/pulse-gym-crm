import type { PlatformRole, UserRole } from "../../generated/prisma/client.js";

export const PLATFORM_PERMISSIONS = [
  "platform.dashboard.read",
  "platform.gym.read",
  "platform.gym.create",
  "platform.gym.manage",
  "platform.gym.invite",
  "platform.gym.suspend",
  "platform.gym.reactivate",
  "platform.gym.archive",
  "platform.plan.read",
  "platform.plan.manage",
  "platform.billing.read",
  "platform.billing.manage",
  "platform.user.read",
  "platform.user.manage",
  "platform.support.read",
  "platform.support.manage",
  "platform.audit.read",
  "platform.settings.read",
  "platform.settings.manage",
] as const;

export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export const TENANT_PERMISSIONS = [
  "tenant.read",
  "tenant.manage",
  "tenant.owner.manage",
  "tenant.admin.manage",
  "branch.read",
  "branch.manage",
  "staff.manage",
  "member.read",
  "member.manage",
  "member.self",
  "trainer.read",
  "trainer.manage",
  "trainer.self",
  "trainer.assignment.read",
  "trainer.assignment.manage",
  "lead.read",
  "lead.manage",
  "membership.read",
  "membership.manage",
  "membership.self",
  "attendance.read",
  "attendance.manage",
  "attendance.self",
  "finance.read",
  "finance.manage",
  "finance.self",
  "schedule.read",
  "schedule.manage",
  "schedule.self",
  "booking.manage",
  "booking.self",
  "workout.read",
  "workout.manage",
  "workout.self",
  "progress.read",
  "progress.write",
  "progress.self",
  "notification.read",
  "notification.manage",
  "notification.self",
  "request.manage",
  "request.self",
  "report.read",
  "audit.read",
] as const;

export type TenantPermission = (typeof TENANT_PERMISSIONS)[number];

/**
 * Platform-level permissions are granted exclusively to verified platform role grants.
 * Platform roles never implicitly grant tenant operational permissions.
 */
export const PLATFORM_ROLE_PERMISSIONS: Record<PlatformRole, ReadonlySet<PlatformPermission>> = {
  PLATFORM_ADMIN: new Set<PlatformPermission>(PLATFORM_PERMISSIONS),
};

const GYM_ADMIN_PERMISSIONS: readonly TenantPermission[] = [
  "tenant.read",
  "tenant.manage",
  "branch.read",
  "branch.manage",
  "staff.manage",
  "member.read",
  "member.manage",
  "trainer.read",
  "trainer.manage",
  "trainer.assignment.read",
  "trainer.assignment.manage",
  "lead.read",
  "lead.manage",
  "membership.read",
  "membership.manage",
  "attendance.read",
  "attendance.manage",
  "finance.read",
  "finance.manage",
  "schedule.read",
  "schedule.manage",
  "booking.manage",
  "workout.read",
  "notification.read",
  "notification.manage",
  "request.manage",
  "report.read",
  "audit.read",
];

/**
 * Tenant-level role permissions.
 * OWNER inherits all GYM_ADMIN operational permissions plus owner-exclusive governance permissions.
 * TRAINER is restricted to coaching and own/assigned resources (never full member directory or finance).
 * MEMBER is restricted strictly to self-owned resources.
 */
export const TENANT_ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<TenantPermission>> = {
  OWNER: new Set<TenantPermission>([
    ...GYM_ADMIN_PERMISSIONS,
    "tenant.owner.manage",
    "tenant.admin.manage",
  ]),
  GYM_ADMIN: new Set<TenantPermission>(GYM_ADMIN_PERMISSIONS),
  TRAINER: new Set<TenantPermission>([
    "tenant.read",
    "trainer.self",
    "schedule.read",
    "schedule.manage",
    "workout.read",
    "workout.manage",
    "progress.read",
    "progress.write",
    "notification.read",
    "notification.self",
  ]),
  MEMBER: new Set<TenantPermission>([
    "tenant.read",
    "member.self",
    "membership.self",
    "attendance.self",
    "finance.self",
    "booking.self",
    "workout.self",
    "progress.self",
    "notification.read",
    "notification.self",
    "request.self",
  ]),
};

/**
 * Least-privileged precedence used only when a multi-role user in the same organization
 * omits an explicit X-Tenant-Role portal selector.
 */
export const TENANT_ROLE_LEAST_PRIVILEGE_ORDER: readonly UserRole[] = [
  "MEMBER",
  "TRAINER",
  "GYM_ADMIN",
  "OWNER",
];

export function hasPlatformPermission(
  platformRoles: readonly PlatformRole[],
  permission: PlatformPermission,
): boolean {
  return platformRoles.some((role) => PLATFORM_ROLE_PERMISSIONS[role]?.has(permission) ?? false);
}

export function hasTenantPermission(role: UserRole, permission: TenantPermission): boolean {
  return TENANT_ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function listPermissionsForTenantRole(role: UserRole): TenantPermission[] {
  return Array.from(TENANT_ROLE_PERMISSIONS[role] ?? []);
}
