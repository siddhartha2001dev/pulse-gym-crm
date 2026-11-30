import { randomBytes } from "node:crypto";
import {
  CACHE_TTLS,
  cacheService,
  invalidatePlatformGymsCache,
  invalidateTenantMembersCache,
  invalidateTenantTrainersCache,
  platformGymsListKey,
  platformGymsNamespaceKey,
} from "../../common/cache/index.js";
import { logSecurityEvent } from "../../common/security/securityLogger.js";
import { AppError } from "../../errors/AppError.js";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import {
  AUDIT_ACTIONS,
  AUDIT_RESOURCE_TYPES,
  pickAllowedAuditFields,
  recordAuditEvent,
  type RequestAuditContext,
} from "../Audit_module/index.js";
import {
  AUTH_TRANSACTION_OPTIONS,
  hashOpaqueToken,
  hashPassword,
  issueUserSession,
  requiredUserContext,
  verifyPassword,
} from "../User_module/auth/service.js";
import { validateNewPassword } from "../User_module/schema.js";
import { formatInvitationDelivery, sendGymInvitationEmail } from "./email.js";
import * as gymRepository from "./repository.js";
import type {
  AcceptGymInvitationInput,
  AcceptedInvitation,
  CreateGymInput,
  GymSummary,
  InvitationDeliveryInfo,
  ProvisionedGym,
  UpdateGymInput,
} from "./types.js";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const GYM_LIST_DATE_FIELDS = new Set(["createdAt", "updatedAt", "invitationExpiresAt"]);

function isGymSummaryList(value: unknown): value is GymSummary[] {
  return Array.isArray(value);
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 100) || "gym"
  );
}

async function availableSlug(database: PrismaClient, preferred: string): Promise<string> {
  const base = slugify(preferred);
  let candidate = base;
  for (let suffix = 2; suffix <= 100; suffix += 1) {
    if (!(await gymRepository.findOrganizationBySlug(database, candidate))) {
      return candidate;
    }
    candidate = `${base}-${suffix}`;
  }
  throw new AppError("Unable to allocate a unique gym address.", 409, "SLUG_UNAVAILABLE");
}

function invitationUrl(token: string, slug: string): string {
  const origin = (process.env.CLIENT_ORIGIN ?? "http://localhost:5173").replace(/\/$/, "");
  return `${origin}/gym/${encodeURIComponent(slug)}/login?invite=${encodeURIComponent(token)}`;
}

async function deliverInvitation(
  invitation: { id: string; email: string; expiresAt: Date; firstName: string; lastName: string },
  gym: { id: string; name: string; slug: string | null },
  token: string,
): Promise<InvitationDeliveryInfo> {
  const inviteUrl = invitationUrl(token, gym.slug ?? slugify(gym.name));
  const deliveryStatus = await sendGymInvitationEmail({
    to: invitation.email,
    recipientName: `${invitation.firstName} ${invitation.lastName}`,
    gymName: gym.name,
    inviteUrl,
    expiresAt: invitation.expiresAt,
  });

  return formatInvitationDelivery(invitation, inviteUrl, deliveryStatus);
}

async function resolveInvitationCredentials(
  database: PrismaClient,
  email: string,
  rawPassword: string,
) {
  const existingUser = await gymRepository.findUserByEmail(database, email);
  if (!existingUser) {
    validateNewPassword(rawPassword);
    return {
      existingUser: null,
      passwordHash: await hashPassword(rawPassword),
    };
  }

  if (!existingUser.isActive) {
    throw new AppError("This account is not active.", 403, "ACCOUNT_INACTIVE");
  }
  if (!(await verifyPassword(rawPassword, existingUser.passwordHash))) {
    throw new AppError(
      "Use the existing account password for this email.",
      401,
      "INVALID_CREDENTIALS",
    );
  }

  return {
    existingUser,
    passwordHash: existingUser.passwordHash,
  };
}

export type PlatformAuditActor = RequestAuditContext & {
  userId?: string;
  displayName?: string;
};

export async function provisionGym(
  database: PrismaClient,
  input: CreateGymInput,
  invitedByUserId: string,
  actorContext?: PlatformAuditActor,
): Promise<ProvisionedGym> {
  const token = randomBytes(48).toString("base64url");
  const tokenHash = hashOpaqueToken(token);
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
  const slug = await availableSlug(database, input.slug ?? input.gymName);

  const result = await database.$transaction(async (tx) => {
    const organization = await gymRepository.createOrganization(tx, {
      name: input.gymName,
      slug,
      status: "PROVISIONING",
    });
    const invitation = await gymRepository.createGymProvisioningInvitation(tx, {
      organizationId: organization.id,
      invitedByUserId,
      email: input.adminEmail,
      firstName: input.adminFirstName,
      lastName: input.adminLastName,
      role: "GYM_ADMIN",
      tokenHash,
      expiresAt,
    });

    await recordAuditEvent(tx, {
      scope: "PLATFORM",
      organizationId: organization.id,
      actorUserId: invitedByUserId,
      actorRole: "PLATFORM_ADMIN",
      actorDisplayName: actorContext?.displayName,
      action: AUDIT_ACTIONS.GYM_CREATED,
      resourceType: AUDIT_RESOURCE_TYPES.GYM,
      resourceId: organization.id,
      resourceLabel: organization.name,
      description: `Provisioned gym "${organization.name}".`,
      newValue: {
        name: organization.name,
        slug: organization.slug,
        status: organization.status,
      },
      requestId: actorContext?.requestId,
      ipAddress: actorContext?.ipAddress,
      userAgent: actorContext?.userAgent,
    });

    await recordAuditEvent(tx, {
      scope: "PLATFORM",
      organizationId: organization.id,
      actorUserId: invitedByUserId,
      actorRole: "PLATFORM_ADMIN",
      actorDisplayName: actorContext?.displayName,
      action: AUDIT_ACTIONS.GYM_ADMIN_INVITED,
      resourceType: AUDIT_RESOURCE_TYPES.GYM_INVITATION,
      resourceId: invitation.id,
      resourceLabel: invitation.email,
      description: `Invited ${invitation.firstName} ${invitation.lastName} as Gym Super Admin.`,
      newValue: {
        email: invitation.email,
        role: "GYM_ADMIN",
        expiresAt: invitation.expiresAt.toISOString(),
      },
      requestId: actorContext?.requestId,
      ipAddress: actorContext?.ipAddress,
      userAgent: actorContext?.userAgent,
    });

    return { organization, invitation };
  });

  await invalidatePlatformGymsCache();

  logSecurityEvent("INVITATION_CREATED", {
    actorUserId: invitedByUserId,
    organizationId: result.organization.id,
    targetType: "GymProvisioningInvitation",
    targetId: result.invitation.id,
  });

  return {
    id: result.organization.id,
    name: result.organization.name,
    slug: result.organization.slug,
    invitation: await deliverInvitation(result.invitation, result.organization, token),
  };
}

export async function listGyms(
  database: PrismaClient,
  scope = "PLATFORM_ADMIN",
): Promise<GymSummary[]> {
  return cacheService.getOrLoadVersioned({
    namespaceKey: platformGymsNamespaceKey(),
    buildKey: (generation) => platformGymsListKey(generation, {}, scope),
    ttlSeconds: CACHE_TTLS.PLATFORM_GYMS_LIST,
    dateFields: GYM_LIST_DATE_FIELDS,
    validate: isGymSummaryList,
    loader: async () => {
      const organizations = await gymRepository.listOrganizations(database);
      return organizations.map((organization) => {
        const invitation = organization.gymInvitations[0] ?? null;
        return {
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          status: organization.status,
          createdAt: organization.createdAt,
          updatedAt: organization.updatedAt,
          adminEmail: invitation?.email ?? null,
          invitationStatus: invitation?.status ?? null,
          invitationExpiresAt: invitation?.expiresAt ?? null,
        };
      });
    },
  });
}

export async function updateGym(
  database: PrismaClient,
  organizationId: string,
  input: UpdateGymInput,
  actorContext?: PlatformAuditActor,
) {
  const organization = await gymRepository.findOrganizationById(database, organizationId);
  if (!organization) {
    throw new AppError("The requested gym was not found.", 404, "GYM_NOT_FOUND");
  }
  if (organization.status === "ARCHIVED") {
    throw new AppError("Archived gyms cannot be edited.", 409, "GYM_ARCHIVED");
  }

  if (input.slug && input.slug !== organization.slug) {
    const duplicate = await gymRepository.findOrganizationBySlug(database, input.slug);
    if (duplicate && duplicate.id !== organizationId) {
      throw new AppError("That gym slug is already in use.", 409, "SLUG_IN_USE");
    }
  }

  const updateData = {
    ...(input.gymName ? { name: input.gymName } : {}),
    ...(input.slug ? { slug: input.slug } : {}),
    ...(input.status ? { status: input.status } : {}),
  };

  const updated = await database.$transaction(async (tx) => {
    const current = await gymRepository.findOrganizationById(tx, organizationId);
    if (!current) {
      throw new AppError("The requested gym was not found.", 404, "GYM_NOT_FOUND");
    }
    if (current.status === "ARCHIVED") {
      throw new AppError("Archived gyms cannot be edited.", 409, "GYM_ARCHIVED");
    }

    const nextOrg = await gymRepository.updateOrganizationById(tx, organizationId, updateData);

    const changedKeys = Object.keys(updateData) as Array<"name" | "slug" | "status">;
    const auditAction =
      input.status === "SUSPENDED" && current.status !== "SUSPENDED"
        ? AUDIT_ACTIONS.GYM_SUSPENDED
        : input.status === "ACTIVE" && current.status === "SUSPENDED"
          ? AUDIT_ACTIONS.GYM_REACTIVATED
          : AUDIT_ACTIONS.GYM_UPDATED;

    await recordAuditEvent(tx, {
      scope: "PLATFORM",
      organizationId,
      actorUserId: actorContext?.userId,
      actorRole: "PLATFORM_ADMIN",
      actorDisplayName: actorContext?.displayName,
      action: auditAction,
      resourceType: AUDIT_RESOURCE_TYPES.GYM,
      resourceId: organizationId,
      resourceLabel: nextOrg.name,
      description:
        auditAction === AUDIT_ACTIONS.GYM_SUSPENDED
          ? `Suspended gym "${nextOrg.name}".`
          : auditAction === AUDIT_ACTIONS.GYM_REACTIVATED
            ? `Reactivated gym "${nextOrg.name}".`
            : `Updated gym "${nextOrg.name}".`,
      previousValue: pickAllowedAuditFields(
        { name: current.name, slug: current.slug, status: current.status },
        changedKeys,
      ),
      newValue: pickAllowedAuditFields(
        { name: nextOrg.name, slug: nextOrg.slug, status: nextOrg.status },
        changedKeys,
      ),
      requestId: actorContext?.requestId,
      ipAddress: actorContext?.ipAddress,
      userAgent: actorContext?.userAgent,
    });

    return nextOrg;
  });

  await invalidatePlatformGymsCache();

  if (input.status && input.status !== organization.status) {
    logSecurityEvent("ORGANIZATION_STATUS_CHANGED", {
      actorUserId: actorContext?.userId,
      organizationId,
      targetType: "Organization",
      targetId: organizationId,
      outcome: `${organization.status}->${input.status}`,
    });
  }

  return updated;
}

export async function archiveGym(
  database: PrismaClient,
  organizationId: string,
  actorContext?: PlatformAuditActor,
) {
  const organization = await gymRepository.findOrganizationById(database, organizationId);
  if (!organization) {
    throw new AppError("The requested gym was not found.", 404, "GYM_NOT_FOUND");
  }
  if (organization.status === "ARCHIVED") {
    throw new AppError("This gym is already archived.", 409, "GYM_ARCHIVED");
  }

  const archived = await database.$transaction(async (tx) => {
    const now = new Date();
    const updated = await gymRepository.updateOrganizationById(tx, organizationId, {
      status: "ARCHIVED",
      archivedAt: now,
    });
    await gymRepository.revokePendingGymInvitations(tx, organizationId, now);
    await gymRepository.deactivateActiveMemberships(tx, organizationId);

    await recordAuditEvent(tx, {
      scope: "PLATFORM",
      organizationId,
      actorUserId: actorContext?.userId,
      actorRole: "PLATFORM_ADMIN",
      actorDisplayName: actorContext?.displayName,
      action: AUDIT_ACTIONS.GYM_ARCHIVED,
      resourceType: AUDIT_RESOURCE_TYPES.GYM,
      resourceId: organizationId,
      resourceLabel: updated.name,
      description: `Archived gym "${updated.name}" and deactivated active memberships.`,
      previousValue: { status: organization.status },
      newValue: { status: updated.status },
      severity: "CRITICAL",
      requestId: actorContext?.requestId,
      ipAddress: actorContext?.ipAddress,
      userAgent: actorContext?.userAgent,
    });

    return updated;
  });

  await invalidatePlatformGymsCache();

  logSecurityEvent("ORGANIZATION_STATUS_CHANGED", {
    actorUserId: actorContext?.userId,
    organizationId,
    targetType: "Organization",
    targetId: organizationId,
    outcome: `${organization.status}->ARCHIVED`,
  });

  return archived;
}

export async function resendGymInvitation(
  database: PrismaClient,
  organizationId: string,
  invitedByUserId: string,
  actorContext?: PlatformAuditActor,
): Promise<ProvisionedGym> {
  const organization = await gymRepository.findOrganizationByIdWithLatestInvitation(
    database,
    organizationId,
  );
  if (!organization) {
    throw new AppError("The requested gym was not found.", 404, "GYM_NOT_FOUND");
  }
  if (organization.status === "ARCHIVED") {
    throw new AppError("Archived gyms cannot receive invitations.", 409, "GYM_ARCHIVED");
  }

  const previous = organization.gymInvitations[0];
  if (!previous) {
    throw new AppError("No administrator invitation exists.", 404, "INVITATION_NOT_FOUND");
  }
  if (previous.status === "ACCEPTED") {
    throw new AppError(
      "This gym administrator has already accepted the invitation.",
      409,
      "INVITATION_ACCEPTED",
    );
  }

  const token = randomBytes(48).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

  const invitation = await database.$transaction(async (tx) => {
    const now = new Date();
    const locked = await gymRepository.lockNonArchivedOrganization(tx, organizationId);
    if (locked.count !== 1) {
      throw new AppError("Archived gyms cannot receive invitations.", 409, "GYM_ARCHIVED");
    }

    const replaced = await gymRepository.revokePendingGymInvitationById(tx, previous.id, now);
    if (replaced.count !== 1) {
      throw new AppError(
        "This invitation changed. Refresh the gym list and try again.",
        409,
        "INVITATION_CHANGED",
      );
    }

    const createdInvitation = await gymRepository.createGymProvisioningInvitation(tx, {
      organizationId,
      invitedByUserId,
      email: previous.email,
      firstName: previous.firstName,
      lastName: previous.lastName,
      role: "GYM_ADMIN",
      tokenHash: hashOpaqueToken(token),
      expiresAt,
    });

    await recordAuditEvent(tx, {
      scope: "PLATFORM",
      organizationId,
      actorUserId: invitedByUserId,
      actorRole: "PLATFORM_ADMIN",
      actorDisplayName: actorContext?.displayName,
      action: AUDIT_ACTIONS.INVITATION_RESENT,
      resourceType: AUDIT_RESOURCE_TYPES.GYM_INVITATION,
      resourceId: createdInvitation.id,
      resourceLabel: createdInvitation.email,
      description: `Resent Gym Super Admin invitation for "${organization.name}".`,
      previousValue: {
        invitationId: previous.id,
        status: previous.status,
      },
      newValue: {
        invitationId: createdInvitation.id,
        status: "PENDING",
      },
      requestId: actorContext?.requestId,
      ipAddress: actorContext?.ipAddress,
      userAgent: actorContext?.userAgent,
    });

    return createdInvitation;
  }, AUTH_TRANSACTION_OPTIONS);

  await invalidatePlatformGymsCache();

  logSecurityEvent("INVITATION_REVOKED", {
    actorUserId: invitedByUserId,
    organizationId: organization.id,
    targetType: "GymProvisioningInvitation",
    targetId: previous.id,
  });
  logSecurityEvent("INVITATION_CREATED", {
    actorUserId: invitedByUserId,
    organizationId: organization.id,
    targetType: "GymProvisioningInvitation",
    targetId: invitation.id,
  });

  return {
    id: organization.id,
    name: organization.name,
    slug: organization.slug,
    invitation: await deliverInvitation(invitation, organization, token),
  };
}

export async function acceptGymInvitation(
  database: PrismaClient,
  input: AcceptGymInvitationInput,
  auditContext?: RequestAuditContext,
): Promise<AcceptedInvitation> {
  const invalidInvitation = () =>
    new AppError(
      "This invitation is invalid or expired. Ask your Master Admin for a fresh link.",
      400,
      "INVITATION_INVALID",
    );

  const invitation = await gymRepository.findInvitationByTokenHash(
    database,
    hashOpaqueToken(input.token),
  );
  if (invitation?.status === "ACCEPTED") {
    throw new AppError(
      "Setup is complete. Sign in with your account password.",
      409,
      "INVITATION_ACCEPTED",
    );
  }
  if (!invitation || invitation.status !== "PENDING" || invitation.expiresAt <= new Date()) {
    throw invalidInvitation();
  }
  if (
    invitation.organization.status === "SUSPENDED" ||
    invitation.organization.status === "ARCHIVED"
  ) {
    throw new AppError(
      "This gym is unavailable. Contact your Master Admin.",
      403,
      "GYM_UNAVAILABLE",
    );
  }

  const { existingUser, passwordHash } = await resolveInvitationCredentials(
    database,
    invitation.email,
    input.password,
  );

  try {
    const accepted = await database.$transaction(async (tx) => {
      const { organizationId, role } = invitation;
      const now = new Date();

      // Lock the gym before touching the invitation, in the same order as archiving it.
      const activated = await gymRepository.activateOrganizationForSetup(tx, organizationId);
      if (activated.count !== 1) {
        throw new AppError(
          "This gym is unavailable. Contact your Master Admin.",
          403,
          "GYM_UNAVAILABLE",
        );
      }

      const claimed = await gymRepository.claimGymProvisioningInvitation(tx, invitation.id, now);
      if (claimed.count !== 1) {
        throw invalidInvitation();
      }

      let userId: string;
      if (existingUser) {
        const verified = await gymRepository.verifyAndUpdateExistingUser(
          tx,
          existingUser.id,
          passwordHash,
          { emailVerifiedAt: existingUser.emailVerifiedAt ?? now },
        );
        if (verified.count !== 1) {
          throw new AppError(
            "The account changed during setup. Try again with its current password.",
            409,
            "ACCOUNT_CHANGED",
          );
        }
        userId = existingUser.id;
      } else {
        const createdUser = await gymRepository.createVerifiedUser(tx, {
          email: invitation.email,
          passwordHash,
          firstName: input.firstName ?? invitation.firstName,
          lastName: input.lastName ?? invitation.lastName,
          emailVerifiedAt: now,
        });
        userId = createdUser.id;
      }

      await gymRepository.upsertActiveMembership(tx, organizationId, userId, role);
      const context = await requiredUserContext(tx, userId);

      await recordAuditEvent(tx, {
        scope: "PLATFORM",
        organizationId,
        actorUserId: userId,
        actorRole: role,
        actorDisplayName: `${context.user.firstName} ${context.user.lastName}`,
        action: AUDIT_ACTIONS.INVITATION_ACCEPTED,
        resourceType: AUDIT_RESOURCE_TYPES.GYM_INVITATION,
        resourceId: invitation.id,
        resourceLabel: invitation.email,
        description: `Accepted Gym Super Admin setup invitation for "${invitation.organization.name}".`,
        previousValue: {
          status: "PENDING",
          organizationStatus: invitation.organization.status,
        },
        newValue: {
          status: "ACCEPTED",
          organizationStatus: "ACTIVE",
          role,
        },
        requestId: auditContext?.requestId,
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
      });

      logSecurityEvent("INVITATION_ACCEPTED", {
        actorUserId: userId,
        organizationId,
        targetType: "GymProvisioningInvitation",
        targetId: invitation.id,
        outcome: role,
      });

      return {
        organizationId,
        organizationSlug:
          context.memberships.find((membership) => membership.organizationId === organizationId)
            ?.organizationSlug ?? null,
        session: await issueUserSession(tx, context),
        role,
      };
    }, AUTH_TRANSACTION_OPTIONS);

    await invalidatePlatformGymsCache();
    return accepted;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError(
        "An account was created for this email during setup. Try again with that account’s password.",
        409,
        "ACCOUNT_CHANGED",
      );
    }
    throw error;
  }
}

export async function acceptWorkspaceInvitation(
  database: PrismaClient,
  input: AcceptGymInvitationInput,
  auditContext?: RequestAuditContext,
): Promise<AcceptedInvitation> {
  const invalidInvitation = () =>
    new AppError(
      "This invitation is invalid or expired. Ask your gym administrator for a fresh link.",
      400,
      "INVITATION_INVALID",
    );

  const invitation = await gymRepository.findWorkspaceInvitationByTokenHash(
    database,
    hashOpaqueToken(input.token),
  );
  if (invitation?.status === "ACCEPTED") {
    throw new AppError(
      "Setup is complete. Sign in with your account password.",
      409,
      "INVITATION_ACCEPTED",
    );
  }
  if (!invitation || invitation.status !== "PENDING" || invitation.expiresAt <= new Date()) {
    throw invalidInvitation();
  }
  if (invitation.role !== "MEMBER" && invitation.role !== "TRAINER") {
    throw invalidInvitation();
  }
  if (
    invitation.organization.status === "SUSPENDED" ||
    invitation.organization.status === "ARCHIVED"
  ) {
    throw new AppError(
      "This gym is unavailable. Contact your gym administrator.",
      403,
      "GYM_UNAVAILABLE",
    );
  }

  const { existingUser, passwordHash } = await resolveInvitationCredentials(
    database,
    invitation.email,
    input.password,
  );

  try {
    const accepted = await database.$transaction(async (tx) => {
      const now = new Date();
      const claimed = await gymRepository.claimWorkspaceInvitation(tx, invitation.id, now);
      if (claimed.count !== 1) {
        throw invalidInvitation();
      }

      let userId: string;
      if (existingUser) {
        const verified = await gymRepository.verifyAndUpdateExistingUser(
          tx,
          existingUser.id,
          passwordHash,
          {
            emailVerifiedAt: existingUser.emailVerifiedAt ?? now,
            ...(input.firstName ? { firstName: input.firstName } : {}),
            ...(input.lastName ? { lastName: input.lastName } : {}),
          },
        );
        if (verified.count !== 1) {
          throw new AppError(
            "The account changed during setup. Try again.",
            409,
            "ACCOUNT_CHANGED",
          );
        }
        userId = existingUser.id;
      } else {
        const createdUser = await gymRepository.createVerifiedUser(tx, {
          email: invitation.email,
          passwordHash,
          firstName: input.firstName ?? invitation.firstName ?? "PULSE",
          lastName: input.lastName ?? invitation.lastName ?? "User",
          emailVerifiedAt: now,
        });
        userId = createdUser.id;
      }

      const activeMembership = await gymRepository.upsertActiveMembership(
        tx,
        invitation.organizationId,
        userId,
        invitation.role,
      );

      if (invitation.role === "MEMBER" && invitation.memberId) {
        await gymRepository.linkGymMemberUser(
          tx,
          invitation.memberId,
          invitation.organizationId,
          userId,
        );
      }

      if (invitation.role === "TRAINER") {
        await gymRepository.activateTrainerProfile(tx, {
          organizationId: invitation.organizationId,
          membershipId: activeMembership.id,
          specialties: invitation.specialties,
          bio: invitation.bio,
        });
      }

      const context = await requiredUserContext(tx, userId);

      await recordAuditEvent(tx, {
        scope: "TENANT",
        organizationId: invitation.organizationId,
        actorUserId: userId,
        actorRole: invitation.role,
        actorDisplayName: `${context.user.firstName} ${context.user.lastName}`,
        action: AUDIT_ACTIONS.INVITATION_ACCEPTED,
        resourceType: AUDIT_RESOURCE_TYPES.WORKSPACE_INVITATION,
        resourceId: invitation.id,
        resourceLabel: invitation.email,
        description: `Accepted ${invitation.role} workspace invitation.`,
        previousValue: { status: "PENDING" },
        newValue: { status: "ACCEPTED", role: invitation.role },
        requestId: auditContext?.requestId,
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
      });

      logSecurityEvent("INVITATION_ACCEPTED", {
        actorUserId: userId,
        organizationId: invitation.organizationId,
        targetType: "WorkspaceInvitation",
        targetId: invitation.id,
        outcome: invitation.role,
      });

      return {
        organizationId: invitation.organizationId,
        organizationSlug:
          context.memberships.find(
            (membership) => membership.organizationId === invitation.organizationId,
          )?.organizationSlug ?? null,
        session: await issueUserSession(tx, context),
        role: invitation.role,
      };
    }, AUTH_TRANSACTION_OPTIONS);

    if (accepted.role === "TRAINER") {
      await invalidateTenantTrainersCache(accepted.organizationId);
    } else if (accepted.role === "MEMBER") {
      await invalidateTenantMembersCache(accepted.organizationId);
    }

    return accepted;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError(
        "An account or membership was created for this email during setup. Try again with that account’s password.",
        409,
        "ACCOUNT_CHANGED",
      );
    }
    throw error;
  }
}

export async function acceptInvitation(
  database: PrismaClient,
  input: AcceptGymInvitationInput,
  auditContext?: RequestAuditContext,
): Promise<AcceptedInvitation> {
  const tokenHash = hashOpaqueToken(input.token);
  const gymInvitation = await gymRepository.findInvitationByTokenHash(database, tokenHash);
  if (gymInvitation) {
    return acceptGymInvitation(database, input, auditContext);
  }
  return acceptWorkspaceInvitation(database, input, auditContext);
}
