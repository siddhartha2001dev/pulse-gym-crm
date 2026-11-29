import type { MembershipStatus, Prisma, PrismaClient } from "../../generated/prisma/client.js";
import type { UpdateTrainerInput } from "./types.js";

export type TrainerDatabase = PrismaClient | Prisma.TransactionClient;

export function listTrainers(database: TrainerDatabase, organizationId: string) {
  return database.membership.findMany({
    where: { organizationId, role: "TRAINER" },
    orderBy: [{ user: { lastName: "asc" } }, { user: { firstName: "asc" } }],
    select: {
      id: true,
      user: { select: { firstName: true, lastName: true, email: true } },
      trainerProfile: {
        select: { id: true, specialties: true, bio: true, status: true },
      },
    },
  });
}

export function listPendingTrainerInvitations(database: TrainerDatabase, organizationId: string) {
  return database.workspaceInvitation.findMany({
    where: { organizationId, role: "TRAINER", status: "PENDING", expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      specialties: true,
      bio: true,
      status: true,
      expiresAt: true,
    },
  });
}

export function findAdminMembership(
  database: TrainerDatabase,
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

export function findOrganizationById(database: TrainerDatabase, organizationId: string) {
  return database.organization.findUnique({ where: { id: organizationId } });
}

export function findPendingTrainerInvitationByEmail(
  database: TrainerDatabase,
  organizationId: string,
  email: string,
) {
  return database.workspaceInvitation.findFirst({
    where: {
      organizationId,
      email,
      role: "TRAINER",
      status: "PENDING",
      expiresAt: { gt: new Date() },
    },
  });
}

export function createTrainerInvitation(
  database: TrainerDatabase,
  data: {
    organizationId: string;
    invitedById: string;
    email: string;
    firstName: string;
    lastName: string;
    specialties?: string;
    bio?: string;
    tokenHash: string;
    expiresAt: Date;
  },
) {
  return database.workspaceInvitation.create({
    data: {
      ...data,
      role: "TRAINER",
    },
  });
}

export function findTrainerProfileById(
  database: TrainerDatabase,
  organizationId: string,
  trainerId: string,
) {
  return database.trainerProfile.findFirst({
    where: { organizationId, id: trainerId },
    include: { membership: { include: { user: true } } },
  });
}

export function findTrainerProfileByMembershipId(
  database: TrainerDatabase,
  organizationId: string,
  membershipId: string,
) {
  return database.trainerProfile.findFirst({
    where: { organizationId, membershipId },
    include: { membership: { include: { user: true } } },
  });
}

export function updateTrainerProfileRecord(
  database: TrainerDatabase,
  organizationId: string,
  profileId: string,
  data: UpdateTrainerInput,
) {
  return database.trainerProfile.update({
    where: { organizationId_id: { organizationId, id: profileId } },
    data,
  });
}

export function updateTrainerMembershipStatus(
  database: TrainerDatabase,
  organizationId: string,
  membershipId: string,
  status: MembershipStatus,
) {
  return database.membership.update({
    where: { organizationId_id: { organizationId, id: membershipId } },
    data: { status },
  });
}

export function createTrainerActivity(
  database: TrainerDatabase,
  data: {
    organizationId: string;
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    metadata: Prisma.InputJsonValue;
  },
) {
  return database.activity.create({ data });
}
