import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  archiveGym,
  listGyms,
  provisionGym,
  resendGymInvitation,
  updateGym,
  type CreateGymInput,
  type GymSummary,
  type PlatformAuditActor,
  type ProvisionedGym,
  type UpdateGymInput,
} from "../Gym_module/index.js";
import { requiredUserContext, type UserContext } from "../User_module/index.js";
import {
  assertPlatformAdminActor,
  assertPlatformPermission,
  resolvePlatformCapabilities,
  resolvePlatformPermissions,
} from "./policy.js";
import type { MasterAdminContextDto } from "./types.js";

/**
 * Resolves the authenticated Master Admin's profile, platform roles,
 * derived platform permissions, and UI/workflow capability flags.
 */
export async function getMasterAdminContext(
  database: PrismaClient,
  actorUserId: string,
): Promise<MasterAdminContextDto> {
  const context = await requiredUserContext(database, actorUserId);
  assertPlatformAdminActor(context);

  const permissions = resolvePlatformPermissions(context.platformRoles);
  const capabilities = resolvePlatformCapabilities(permissions);

  return {
    id: context.user.id,
    displayName: `${context.user.firstName} ${context.user.lastName}`.trim(),
    firstName: context.user.firstName,
    lastName: context.user.lastName,
    email: context.user.email,
    // requiredUserContext rejects inactive users with 403 ACCOUNT_INACTIVE.
    isActive: true,
    role: context.platformRoles[0] ?? "PLATFORM_ADMIN",
    roles: [...context.platformRoles],
    permissions,
    capabilities,
  };
}

/**
 * Delegates platform gym listing through the Master Admin orchestration layer.
 */
export async function listManagedGyms(
  database: PrismaClient,
  actor: UserContext,
): Promise<GymSummary[]> {
  assertPlatformPermission(actor, "platform.gym.read");
  return listGyms(database, actor.platformRoles[0] ?? "PLATFORM_ADMIN");
}

/**
 * Delegates gym tenant provisioning and Super Admin invitation creation to Gym_module.
 */
export async function provisionManagedGym(
  database: PrismaClient,
  actor: UserContext,
  input: CreateGymInput,
  actorContext?: PlatformAuditActor,
): Promise<ProvisionedGym> {
  assertPlatformPermission(actor, "platform.gym.create");
  return provisionGym(database, input, actor.user.id, actorContext);
}

/**
 * Delegates gym metadata/status updates (including suspend/reactivate) to Gym_module.
 */
export async function updateManagedGym(
  database: PrismaClient,
  actor: UserContext,
  organizationId: string,
  input: UpdateGymInput,
  actorContext?: PlatformAuditActor,
) {
  assertPlatformPermission(actor, "platform.gym.manage");
  return updateGym(database, organizationId, input, actorContext);
}

/**
 * Delegates gym archival and session/membership revocation to Gym_module.
 */
export async function archiveManagedGym(
  database: PrismaClient,
  actor: UserContext,
  organizationId: string,
  actorContext?: PlatformAuditActor,
) {
  assertPlatformPermission(actor, "platform.gym.archive");
  return archiveGym(database, organizationId, actorContext);
}

/**
 * Delegates pending Super Admin invitation re-issuance to Gym_module.
 */
export async function resendManagedGymInvitation(
  database: PrismaClient,
  actor: UserContext,
  organizationId: string,
  actorContext?: PlatformAuditActor,
): Promise<ProvisionedGym> {
  assertPlatformPermission(actor, "platform.gym.invite");
  return resendGymInvitation(database, organizationId, actor.user.id, actorContext);
}
