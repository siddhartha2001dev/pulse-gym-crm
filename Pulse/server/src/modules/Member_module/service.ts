import { randomBytes } from "node:crypto";
import {
  CACHE_TTLS,
  cacheService,
  invalidateTenantMembersCache,
  tenantMembersListKey,
  tenantMembersNamespaceKey,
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
import { AUTH_TRANSACTION_OPTIONS, hashOpaqueToken } from "../User_module/auth/service.js";
import { formatInvitationDelivery, sendWorkspaceInvitationEmail } from "../Gym_module/email.js";
import { assertMemberOrganizationWritable, requireMemberInOrganization } from "./policy.js";
import * as memberRepository from "./repository.js";
import type {
  CreateMemberInput,
  MemberMutationResult,
  MemberSummary,
  UpdateMemberInput,
} from "./types.js";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MEMBER_LIST_DATE_FIELDS = new Set(["joinedOn"]);

function isMemberSummaryList(value: unknown): value is MemberSummary[] {
  return Array.isArray(value);
}

export type MemberAuditActorContext = RequestAuditContext & {
  displayName?: string;
};

function invitationUrl(token: string): string {
  const origin = (process.env.CLIENT_ORIGIN ?? "http://localhost:5173").replace(/\/$/, "");
  return `${origin}/accept-invite?token=${encodeURIComponent(token)}`;
}

type MemberRecord = Awaited<ReturnType<typeof memberRepository.listMembers>>[number];

function memberSummary(member: MemberRecord): MemberSummary {
  return {
    id: member.id,
    memberCode: member.memberCode,
    firstName: member.firstName,
    lastName: member.lastName,
    email: member.email,
    phone: member.phone,
    joinedOn: member.joinedOn,
    status: member.status,
    invitationStatus: member.invitations?.[0]?.status ?? null,
  };
}

function generateMemberCode(): string {
  return `PULSE-${randomBytes(4).toString("hex").toUpperCase()}`;
}

async function requireAdminMembership(
  database: PrismaClient,
  organizationId: string,
  actorUserId: string,
) {
  const membership = await memberRepository.findAdminMembership(
    database,
    organizationId,
    actorUserId,
  );
  if (!membership) {
    throw new AppError(
      "Only an active gym administrator can manage people.",
      403,
      "STAFF_MANAGE_REQUIRED",
    );
  }
  return membership;
}

async function inviteMember(
  database: PrismaClient,
  organizationId: string,
  memberId: string,
  actor: { id: string; userId: string; role: string },
  input: CreateMemberInput,
  gymName: string,
  auditContext?: MemberAuditActorContext,
): Promise<MemberMutationResult["invitation"] | undefined> {
  const email = input.email;
  if (!email) return undefined;

  const token = randomBytes(48).toString("base64url");
  const invitation = await database.$transaction(async (tx) => {
    await memberRepository.revokePendingMemberInvitations(tx, organizationId, email, new Date());
    const createdInvitation = await memberRepository.createMemberInvitation(tx, {
      organizationId,
      invitedById: actor.id,
      email,
      firstName: input.firstName,
      lastName: input.lastName,
      memberId,
      tokenHash: hashOpaqueToken(token),
      expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
    });

    await recordAuditEvent(tx, {
      scope: "TENANT",
      organizationId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      actorDisplayName: auditContext?.displayName,
      action: AUDIT_ACTIONS.INVITATION_CREATED,
      resourceType: AUDIT_RESOURCE_TYPES.WORKSPACE_INVITATION,
      resourceId: createdInvitation.id,
      resourceLabel: createdInvitation.email,
      description: `Sent member workspace invitation to ${createdInvitation.email}.`,
      newValue: { email: createdInvitation.email, role: "MEMBER", memberId },
      requestId: auditContext?.requestId,
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return createdInvitation;
  });

  const inviteUrl = invitationUrl(token);
  const deliveryStatus = await sendWorkspaceInvitationEmail({
    to: invitation.email,
    recipientName: `${invitation.firstName ?? input.firstName} ${invitation.lastName ?? input.lastName}`,
    gymName,
    role: "MEMBER",
    inviteUrl,
    expiresAt: invitation.expiresAt,
  });

  logSecurityEvent("INVITATION_CREATED", {
    actorUserId: actor.userId,
    organizationId,
    targetType: "WorkspaceInvitation",
    targetId: invitation.id,
    outcome: "MEMBER",
  });

  return formatInvitationDelivery(invitation, inviteUrl, deliveryStatus);
}

export async function listGymMembers(
  database: PrismaClient,
  organizationId: string,
  scope = "DEFAULT",
): Promise<MemberSummary[]> {
  return cacheService.getOrLoadVersioned({
    namespaceKey: tenantMembersNamespaceKey(organizationId),
    buildKey: (generation) => tenantMembersListKey(organizationId, generation, {}, scope),
    ttlSeconds: CACHE_TTLS.TENANT_MEMBERS_LIST,
    dateFields: MEMBER_LIST_DATE_FIELDS,
    validate: isMemberSummaryList,
    loader: async () => {
      const members = await memberRepository.listMembers(database, organizationId);
      return members.map((member) => memberSummary(member));
    },
  });
}

export async function createGymMember(
  database: PrismaClient,
  organizationId: string,
  actorUserId: string,
  input: CreateMemberInput,
  auditContext?: MemberAuditActorContext,
): Promise<MemberMutationResult> {
  const actor = await requireAdminMembership(database, organizationId, actorUserId);
  const organization = await memberRepository.findOrganizationById(database, organizationId);
  assertMemberOrganizationWritable(organization);

  if (input.email) {
    const duplicate = await memberRepository.findMemberByEmail(
      database,
      organizationId,
      input.email,
    );
    if (duplicate) {
      throw new AppError("A member already uses this email in this gym.", 409, "MEMBER_EXISTS");
    }
  }

  const member = await database.$transaction(async (tx) => {
    let created: MemberRecord | undefined;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        created = await memberRepository.createMemberRecord(tx, {
          organizationId,
          memberCode: generateMemberCode(),
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          phone: input.phone,
          joinedOn: input.joinedOn ? new Date(`${input.joinedOn}T00:00:00.000Z`) : new Date(),
          notes: input.notes,
        });
        break;
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== "P2002" ||
          attempt === 4
        ) {
          throw error;
        }
      }
    }

    if (!created) {
      throw new AppError(
        "Unable to allocate a member ID. Try again.",
        503,
        "MEMBER_ID_UNAVAILABLE",
      );
    }

    await memberRepository.createMemberActivity(tx, {
      organizationId,
      actorId: actor.userId,
      action: "MEMBER_CREATED",
      entityId: created.id,
      metadata: { memberCode: created.memberCode },
    });

    await recordAuditEvent(tx, {
      scope: "TENANT",
      organizationId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      actorDisplayName: auditContext?.displayName,
      action: AUDIT_ACTIONS.MEMBER_CREATED,
      resourceType: AUDIT_RESOURCE_TYPES.GYM_MEMBER,
      resourceId: created.id,
      resourceLabel: `${created.firstName} ${created.lastName}`,
      description: `Created member ${created.memberCode}.`,
      newValue: {
        memberCode: created.memberCode,
        firstName: created.firstName,
        lastName: created.lastName,
        status: created.status,
      },
      requestId: auditContext?.requestId,
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return created;
  }, AUTH_TRANSACTION_OPTIONS);

  let invitation;
  try {
    invitation = input.sendInvite
      ? await inviteMember(
          database,
          organizationId,
          member.id,
          actor,
          input,
          organization.name,
          auditContext,
        )
      : undefined;
  } finally {
    await invalidateTenantMembersCache(organizationId);
  }

  const refreshed = await memberRepository.findMember(database, organizationId, member.id);
  if (!refreshed) {
    throw new AppError("The created member could not be reloaded.", 500, "MEMBER_NOT_FOUND");
  }

  return { member: memberSummary(refreshed), ...(invitation ? { invitation } : {}) };
}

export async function updateGymMember(
  database: PrismaClient,
  organizationId: string,
  actorUserId: string,
  memberId: string,
  input: UpdateMemberInput,
  auditContext?: MemberAuditActorContext,
): Promise<MemberSummary> {
  const actor = await requireAdminMembership(database, organizationId, actorUserId);
  const organization = await memberRepository.findOrganizationById(database, organizationId);
  assertMemberOrganizationWritable(organization);
  const existing = await requireMemberInOrganization(database, organizationId, memberId);

  if (input.email) {
    const duplicate = await memberRepository.findMemberByEmail(
      database,
      organizationId,
      input.email,
      memberId,
    );
    if (duplicate) {
      throw new AppError("A member already uses this email in this gym.", 409, "MEMBER_EXISTS");
    }
  }

  const updated = await database.$transaction(async (tx) => {
    const result = await memberRepository.updateMemberRecord(tx, organizationId, memberId, input);
    await memberRepository.createMemberActivity(tx, {
      organizationId,
      actorId: actor.userId,
      action: "MEMBER_UPDATED",
      entityId: memberId,
      metadata: { fields: Object.keys(input) },
    });

    const changedKeys = Object.keys(input) as Array<keyof UpdateMemberInput>;
    const auditAction =
      input.status === "INACTIVE" && existing.status !== "INACTIVE"
        ? AUDIT_ACTIONS.MEMBER_DEACTIVATED
        : input.status === "ACTIVE" && existing.status === "INACTIVE"
          ? AUDIT_ACTIONS.MEMBER_REACTIVATED
          : AUDIT_ACTIONS.MEMBER_UPDATED;

    await recordAuditEvent(tx, {
      scope: "TENANT",
      organizationId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      actorDisplayName: auditContext?.displayName,
      action: auditAction,
      resourceType: AUDIT_RESOURCE_TYPES.GYM_MEMBER,
      resourceId: memberId,
      resourceLabel: `${result.firstName} ${result.lastName}`,
      description: `Updated member ${result.memberCode}.`,
      previousValue: pickAllowedAuditFields(
        {
          firstName: existing.firstName,
          lastName: existing.lastName,
          email: existing.email,
          phone: existing.phone,
          status: existing.status,
        },
        changedKeys.filter(
          (k): k is "firstName" | "lastName" | "email" | "phone" | "status" => k !== "notes",
        ),
      ),
      newValue: pickAllowedAuditFields(
        {
          firstName: result.firstName,
          lastName: result.lastName,
          email: result.email,
          phone: result.phone,
          status: result.status,
        },
        changedKeys.filter(
          (k): k is "firstName" | "lastName" | "email" | "phone" | "status" => k !== "notes",
        ),
      ),
      requestId: auditContext?.requestId,
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return result;
  }, AUTH_TRANSACTION_OPTIONS);

  await invalidateTenantMembersCache(organizationId);

  return memberSummary(updated);
}
