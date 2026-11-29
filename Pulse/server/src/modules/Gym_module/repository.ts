import type { Prisma, PrismaClient, UserRole } from "../../generated/prisma/client.js";

export type GymDatabase = PrismaClient | Prisma.TransactionClient;

export function findOrganizationById(database: GymDatabase, organizationId: string) {
  return database.organization.findUnique({ where: { id: organizationId } });
}

export function findOrganizationByIdWithLatestInvitation(
  database: GymDatabase,
  organizationId: string,
) {
  return database.organization.findUnique({
    where: { id: organizationId },
    include: { gymInvitations: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
}

export function findOrganizationBySlug(database: GymDatabase, slug: string) {
  return database.organization.findUnique({ where: { slug } });
}

export function listOrganizations(database: GymDatabase) {
  return database.organization.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      gymInvitations: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { email: true, status: true, expiresAt: true },
      },
    },
  });
}

export function createOrganization(
  database: GymDatabase,
  data: { name: string; slug: string; status: "PROVISIONING" | "ACTIVE" },
) {
  return database.organization.create({ data });
}

export function updateOrganizationById(
  database: GymDatabase,
  organizationId: string,
  data: {
    name?: string;
    slug?: string;
    status?: "ACTIVE" | "SUSPENDED" | "ARCHIVED";
    archivedAt?: Date;
  },
) {
  return database.organization.update({
    where: { id: organizationId },
    data,
  });
}

export function lockNonArchivedOrganization(database: GymDatabase, organizationId: string) {
  return database.organization.updateMany({
    where: { id: organizationId, status: { not: "ARCHIVED" } },
    data: { updatedAt: new Date() },
  });
}

export function activateOrganizationForSetup(database: GymDatabase, organizationId: string) {
  return database.organization.updateMany({
    where: { id: organizationId, status: { in: ["PROVISIONING", "ACTIVE"] } },
    data: { status: "ACTIVE" },
  });
}

export function createGymProvisioningInvitation(
  database: GymDatabase,
  data: {
    organizationId: string;
    invitedByUserId: string;
    email: string;
    firstName: string;
    lastName: string;
    role: UserRole;
    tokenHash: string;
    expiresAt: Date;
  },
) {
  return database.gymProvisioningInvitation.create({ data });
}

export function findInvitationByTokenHash(database: GymDatabase, tokenHash: string) {
  return database.gymProvisioningInvitation.findUnique({
    where: { tokenHash },
    include: { organization: true },
  });
}

export function revokePendingGymInvitations(
  database: GymDatabase,
  organizationId: string,
  revokedAt: Date,
) {
  return database.gymProvisioningInvitation.updateMany({
    where: { organizationId, status: "PENDING" },
    data: { status: "REVOKED", revokedAt },
  });
}

export function revokePendingGymInvitationById(
  database: GymDatabase,
  invitationId: string,
  revokedAt: Date,
) {
  return database.gymProvisioningInvitation.updateMany({
    where: { id: invitationId, status: "PENDING" },
    data: { status: "REVOKED", revokedAt },
  });
}

export function claimGymProvisioningInvitation(
  database: GymDatabase,
  invitationId: string,
  now: Date,
) {
  return database.gymProvisioningInvitation.updateMany({
    where: { id: invitationId, status: "PENDING", expiresAt: { gt: now } },
    data: { status: "ACCEPTED", acceptedAt: now },
  });
}

export function findWorkspaceInvitationByTokenHash(database: GymDatabase, tokenHash: string) {
  return database.workspaceInvitation.findUnique({
    where: { tokenHash },
    include: { organization: true, member: true },
  });
}

export function claimWorkspaceInvitation(database: GymDatabase, invitationId: string, now: Date) {
  return database.workspaceInvitation.updateMany({
    where: { id: invitationId, status: "PENDING", expiresAt: { gt: now } },
    data: { status: "ACCEPTED", acceptedAt: now },
  });
}

export function deactivateActiveMemberships(database: GymDatabase, organizationId: string) {
  return database.membership.updateMany({
    where: { organizationId, status: "ACTIVE" },
    data: { status: "DEACTIVATED" },
  });
}

export function findUserByEmail(database: GymDatabase, email: string) {
  return database.user.findUnique({ where: { email } });
}

export function verifyAndUpdateExistingUser(
  database: GymDatabase,
  userId: string,
  passwordHash: string,
  data: {
    emailVerifiedAt: Date;
    firstName?: string;
    lastName?: string;
  },
) {
  return database.user.updateMany({
    where: { id: userId, passwordHash, isActive: true },
    data,
  });
}

export function createVerifiedUser(
  database: GymDatabase,
  data: {
    email: string;
    passwordHash: string;
    firstName: string;
    lastName: string;
    emailVerifiedAt: Date;
  },
) {
  return database.user.create({ data });
}

export async function upsertActiveMembership(
  database: GymDatabase,
  organizationId: string,
  userId: string,
  role: UserRole,
) {
  const existing = await database.membership.findFirst({
    where: { organizationId, userId, role },
  });
  if (existing) {
    return database.membership.update({
      where: { id: existing.id },
      data: { status: "ACTIVE" },
    });
  }
  return database.membership.create({
    data: { organizationId, userId, role },
  });
}

export function linkGymMemberUser(
  database: GymDatabase,
  memberId: string,
  organizationId: string,
  userId: string,
) {
  return database.gymMember.updateMany({
    where: { id: memberId, organizationId, userId: null },
    data: { userId },
  });
}

export function activateTrainerProfile(
  database: GymDatabase,
  data: {
    organizationId: string;
    membershipId: string;
    specialties: string | null;
    bio: string | null;
  },
) {
  return database.trainerProfile.upsert({
    where: {
      organizationId_membershipId: {
        organizationId: data.organizationId,
        membershipId: data.membershipId,
      },
    },
    update: { status: "ACTIVE" },
    create: {
      organizationId: data.organizationId,
      membershipId: data.membershipId,
      specialties: data.specialties,
      bio: data.bio,
      status: "ACTIVE",
    },
  });
}
