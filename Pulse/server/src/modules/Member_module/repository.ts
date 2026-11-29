import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import type { UpdateMemberInput } from "./types.js";

export type MemberDatabase = PrismaClient | Prisma.TransactionClient;

export function listMembers(database: MemberDatabase, organizationId: string) {
  return database.gymMember.findMany({
    where: { organizationId },
    orderBy: [{ status: "asc" }, { lastName: "asc" }, { firstName: "asc" }],
    select: {
      id: true,
      memberCode: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      joinedOn: true,
      status: true,
      invitations: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { status: true },
      },
    },
  });
}

export function findMember(database: MemberDatabase, organizationId: string, id: string) {
  return database.gymMember.findFirst({
    where: { organizationId, id },
    include: {
      invitations: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { status: true },
      },
    },
  });
}

export function findMemberByUserId(
  database: MemberDatabase,
  organizationId: string,
  userId: string,
) {
  return database.gymMember.findFirst({
    where: { organizationId, userId, status: "ACTIVE" },
    include: {
      invitations: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { status: true },
      },
    },
  });
}

export function findMemberByEmail(
  database: MemberDatabase,
  organizationId: string,
  email: string,
  excludeMemberId?: string,
) {
  return database.gymMember.findFirst({
    where: {
      organizationId,
      email,
      ...(excludeMemberId ? { id: { not: excludeMemberId } } : {}),
    },
  });
}

export function findOrganizationById(database: MemberDatabase, organizationId: string) {
  return database.organization.findUnique({ where: { id: organizationId } });
}

export function findAdminMembership(
  database: MemberDatabase,
  organizationId: string,
  actorUserId: string,
) {
  return database.membership.findFirst({
    where: {
      organizationId,
      userId: actorUserId,
      role: { in: ["GYM_ADMIN", "OWNER"] },
      status: "ACTIVE",
    },
  });
}

export function revokePendingMemberInvitations(
  database: MemberDatabase,
  organizationId: string,
  email: string,
  revokedAt: Date,
) {
  return database.workspaceInvitation.updateMany({
    where: { organizationId, email, role: "MEMBER", status: "PENDING" },
    data: { status: "REVOKED", revokedAt },
  });
}

export function createMemberInvitation(
  database: MemberDatabase,
  data: {
    organizationId: string;
    invitedById: string;
    email: string;
    firstName: string;
    lastName: string;
    memberId: string;
    tokenHash: string;
    expiresAt: Date;
  },
) {
  return database.workspaceInvitation.create({
    data: {
      ...data,
      role: "MEMBER",
    },
  });
}

export function createMemberRecord(
  database: MemberDatabase,
  data: {
    organizationId: string;
    memberCode: string;
    firstName: string;
    lastName: string;
    email?: string;
    phone?: string;
    joinedOn: Date;
    notes?: string;
  },
) {
  return database.gymMember.create({
    data,
    include: {
      invitations: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true } },
    },
  });
}

export function updateMemberRecord(
  database: MemberDatabase,
  organizationId: string,
  memberId: string,
  data: UpdateMemberInput,
) {
  return database.gymMember.update({
    where: { organizationId_id: { organizationId, id: memberId } },
    data,
    include: {
      invitations: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true } },
    },
  });
}

export function createMemberActivity(
  database: MemberDatabase,
  data: {
    organizationId: string;
    actorId: string;
    action: string;
    entityId: string;
    metadata: Prisma.InputJsonValue;
  },
) {
  return database.activity.create({
    data: {
      organizationId: data.organizationId,
      actorId: data.actorId,
      action: data.action,
      entityType: "GymMember",
      entityId: data.entityId,
      metadata: data.metadata,
    },
  });
}
