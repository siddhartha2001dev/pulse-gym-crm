import { randomBytes } from "node:crypto";
import {
  CACHE_TTLS,
  cacheService,
  invalidateTenantTrainersCache,
  tenantTrainersListKey,
  tenantTrainersNamespaceKey,
} from "../../common/cache/index.js";
import { logSecurityEvent } from "../../common/security/securityLogger.js";
import { AppError } from "../../errors/AppError.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  AUDIT_ACTIONS,
  AUDIT_RESOURCE_TYPES,
  pickAllowedAuditFields,
  recordAuditEvent,
  type RequestAuditContext,
} from "../Audit_module/index.js";
import { AUTH_TRANSACTION_OPTIONS, hashOpaqueToken } from "../User_module/auth/service.js";
import { formatInvitationDelivery, sendWorkspaceInvitationEmail } from "../Gym_module/email.js";
import { assertTrainerOrganizationWritable } from "./policy.js";
import * as trainerRepository from "./repository.js";
import type {
  CreateTrainerInput,
  TrainerMutationResult,
  TrainerSummary,
  UpdateTrainerInput,
} from "./types.js";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function isTrainerSummaryList(value: unknown): value is TrainerSummary[] {
  return Array.isArray(value);
}

export type TrainerAuditActorContext = RequestAuditContext & {
  displayName?: string;
};

function invitationUrl(token: string): string {
  const origin = (process.env.CLIENT_ORIGIN ?? "http://localhost:5173").replace(/\/$/, "");
  return `${origin}/accept-invite?token=${encodeURIComponent(token)}`;
}

async function requireAdminMembership(
  database: PrismaClient,
  organizationId: string,
  actorUserId: string,
) {
  const membership = await trainerRepository.findAdminMembership(
    database,
    organizationId,
    actorUserId,
  );
  if (!membership) {
    throw new AppError(
      "Only an active gym administrator can manage trainers.",
      403,
      "STAFF_MANAGE_REQUIRED",
    );
  }
  return membership;
}

function trainerSummary(
  item: Awaited<ReturnType<typeof trainerRepository.listTrainers>>[number],
): TrainerSummary {
  return {
    id: item.trainerProfile?.id ?? item.id,
    membershipId: item.id,
    firstName: item.user.firstName,
    lastName: item.user.lastName,
    email: item.user.email,
    specialties: item.trainerProfile?.specialties ?? null,
    bio: item.trainerProfile?.bio ?? null,
    status: item.trainerProfile?.status ?? "ACTIVE",
    invitationStatus: null,
  };
}

export async function listGymTrainers(
  database: PrismaClient,
  organizationId: string,
  scope = "DEFAULT",
): Promise<TrainerSummary[]> {
  return cacheService.getOrLoadVersioned({
    namespaceKey: tenantTrainersNamespaceKey(organizationId),
    buildKey: (generation) => tenantTrainersListKey(organizationId, generation, {}, scope),
    ttlSeconds: CACHE_TTLS.TENANT_TRAINERS_LIST,
    validate: isTrainerSummaryList,
    loader: async () => {
      const [trainers, pending] = await Promise.all([
        trainerRepository.listTrainers(database, organizationId),
        trainerRepository.listPendingTrainerInvitations(database, organizationId),
      ]);

      return [
        ...trainers.map(trainerSummary),
        ...pending.map((invitation) => ({
          id: invitation.id,
          membershipId: null,
          firstName: invitation.firstName ?? "",
          lastName: invitation.lastName ?? "",
          email: invitation.email,
          specialties: invitation.specialties,
          bio: invitation.bio,
          status: "PENDING_INVITE" as const,
          invitationStatus: invitation.status,
        })),
      ];
    },
  });
}

export async function createGymTrainer(
  database: PrismaClient,
  organizationId: string,
  actorUserId: string,
  input: CreateTrainerInput,
  auditContext?: TrainerAuditActorContext,
): Promise<TrainerMutationResult> {
  const actor = await requireAdminMembership(database, organizationId, actorUserId);
  const organization = await trainerRepository.findOrganizationById(database, organizationId);
  assertTrainerOrganizationWritable(organization);

  const existingInvite = await trainerRepository.findPendingTrainerInvitationByEmail(
    database,
    organizationId,
    input.email,
  );
  if (existingInvite) {
    throw new AppError(
      "A trainer invitation is already pending for this email.",
      409,
      "TRAINER_INVITE_EXISTS",
    );
  }

  const token = randomBytes(48).toString("base64url");
  const invitation = await database.$transaction(async (tx) => {
    const created = await trainerRepository.createTrainerInvitation(tx, {
      organizationId,
      invitedById: actor.id,
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      specialties: input.specialties,
      bio: input.bio,
      tokenHash: hashOpaqueToken(token),
      expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
    });

    await trainerRepository.createTrainerActivity(tx, {
      organizationId,
      actorId: actor.userId,
      action: "TRAINER_INVITED",
      entityType: "WorkspaceInvitation",
      entityId: created.id,
      metadata: { email: input.email },
    });

    await recordAuditEvent(tx, {
      scope: "TENANT",
      organizationId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      actorDisplayName: auditContext?.displayName,
      action: AUDIT_ACTIONS.TRAINER_INVITED,
      resourceType: AUDIT_RESOURCE_TYPES.WORKSPACE_INVITATION,
      resourceId: created.id,
      resourceLabel: input.email,
      description: `Invited ${input.firstName} ${input.lastName} as trainer.`,
      newValue: {
        email: input.email,
        firstName: input.firstName,
        lastName: input.lastName,
        specialties: input.specialties ?? null,
        role: "TRAINER",
      },
      requestId: auditContext?.requestId,
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return created;
  }, AUTH_TRANSACTION_OPTIONS);

  await invalidateTenantTrainersCache(organizationId);

  const inviteUrl = invitationUrl(token);
  const deliveryStatus = await sendWorkspaceInvitationEmail({
    to: invitation.email,
    recipientName: `${input.firstName} ${input.lastName}`,
    gymName: organization.name,
    role: "TRAINER",
    inviteUrl,
    expiresAt: invitation.expiresAt,
  });

  logSecurityEvent("INVITATION_CREATED", {
    actorUserId,
    organizationId,
    targetType: "WorkspaceInvitation",
    targetId: invitation.id,
    outcome: "TRAINER",
  });

  return {
    trainer: {
      id: invitation.id,
      membershipId: null,
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      specialties: input.specialties ?? null,
      bio: input.bio ?? null,
      status: "PENDING_INVITE",
      invitationStatus: "PENDING",
    },
    invitation: formatInvitationDelivery(invitation, inviteUrl, deliveryStatus),
  };
}

export async function updateGymTrainer(
  database: PrismaClient,
  organizationId: string,
  actorUserId: string,
  trainerId: string,
  input: UpdateTrainerInput,
  auditContext?: TrainerAuditActorContext,
): Promise<TrainerSummary> {
  const actor = await requireAdminMembership(database, organizationId, actorUserId);
  const organization = await trainerRepository.findOrganizationById(database, organizationId);
  assertTrainerOrganizationWritable(organization);
  const profile = await trainerRepository.findTrainerProfileById(
    database,
    organizationId,
    trainerId,
  );
  if (!profile) {
    throw new AppError("The requested trainer was not found.", 404, "TRAINER_NOT_FOUND");
  }

  const updated = await database.$transaction(async (tx) => {
    const result = await trainerRepository.updateTrainerProfileRecord(
      tx,
      organizationId,
      profile.id,
      input,
    );

    if (input.status) {
      await trainerRepository.updateTrainerMembershipStatus(
        tx,
        organizationId,
        profile.membershipId,
        input.status === "ACTIVE" ? "ACTIVE" : "DEACTIVATED",
      );
    }

    await trainerRepository.createTrainerActivity(tx, {
      organizationId,
      actorId: actor.userId,
      action: "TRAINER_UPDATED",
      entityType: "TrainerProfile",
      entityId: profile.id,
      metadata: { fields: Object.keys(input) },
    });

    const changedKeys = Object.keys(input) as Array<keyof UpdateTrainerInput>;
    const auditAction =
      input.status === "DEACTIVATED" && profile.status !== "DEACTIVATED"
        ? AUDIT_ACTIONS.TRAINER_DEACTIVATED
        : input.status === "ACTIVE" && profile.status !== "ACTIVE"
          ? AUDIT_ACTIONS.TRAINER_REACTIVATED
          : AUDIT_ACTIONS.TRAINER_UPDATED;

    await recordAuditEvent(tx, {
      scope: "TENANT",
      organizationId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      actorDisplayName: auditContext?.displayName,
      action: auditAction,
      resourceType: AUDIT_RESOURCE_TYPES.TRAINER_PROFILE,
      resourceId: profile.id,
      resourceLabel: `${profile.membership.user.firstName} ${profile.membership.user.lastName}`,
      description: `Updated trainer profile for ${profile.membership.user.firstName} ${profile.membership.user.lastName}.`,
      previousValue: pickAllowedAuditFields(
        {
          specialties: profile.specialties,
          bio: profile.bio,
          status: profile.status,
        },
        changedKeys,
      ),
      newValue: pickAllowedAuditFields(
        {
          specialties: result.specialties,
          bio: result.bio,
          status: result.status,
        },
        changedKeys,
      ),
      requestId: auditContext?.requestId,
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return result;
  }, AUTH_TRANSACTION_OPTIONS);

  await invalidateTenantTrainersCache(organizationId);

  return {
    id: updated.id,
    membershipId: updated.membershipId,
    firstName: profile.membership.user.firstName,
    lastName: profile.membership.user.lastName,
    email: profile.membership.user.email,
    specialties: updated.specialties,
    bio: updated.bio,
    status: updated.status,
    invitationStatus: null,
  };
}
