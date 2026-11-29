import type { Prisma } from "../../generated/prisma/client.js";
import type { RegisterInput } from "./types.js";

export type UserDatabase = Prisma.TransactionClient;

export function findUserByEmail(database: UserDatabase, email: string) {
  return database.user.findUnique({ where: { email } });
}

export function findUserById(database: UserDatabase, id: string) {
  return database.user.findUnique({ where: { id } });
}

export function findUserContext(database: UserDatabase, userId: string) {
  return database.user.findUnique({
    where: { id: userId },
    include: { memberships: { include: { organization: true } }, platformGrants: true },
  });
}

export function createUserSession(
  database: UserDatabase,
  data: { userId: string; tokenHash: string; expiresAt: Date },
) {
  return database.refreshSession.create({ data });
}

export function findSessionByHash(database: UserDatabase, tokenHash: string) {
  return database.refreshSession.findUnique({ where: { tokenHash } });
}

export function findSessionById(database: UserDatabase, id: string) {
  return database.refreshSession.findUnique({ where: { id } });
}

export function findActiveSession(database: UserDatabase, id: string, userId: string) {
  return database.refreshSession.findFirst({
    where: { id, userId, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true },
  });
}

export function markSessionRotated(
  database: UserDatabase,
  sessionId: string,
  replacedById: string,
  revokedAt: Date,
) {
  return database.refreshSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt, replacedById },
  });
}

export function revokeRefreshToken(database: UserDatabase, tokenHash: string) {
  return database.refreshSession.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export function revokeSessionById(database: UserDatabase, id: string, revokedAt: Date) {
  return database.refreshSession.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt },
  });
}

export function revokeAllUserSessions(database: UserDatabase, userId: string, revokedAt: Date) {
  return database.refreshSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt },
  });
}

export function deleteExpiredSessions(database: UserDatabase, cutoff: Date) {
  return database.refreshSession.deleteMany({
    where: { expiresAt: { lt: cutoff } },
  });
}

export async function createUserWithGym(
  database: UserDatabase,
  input: RegisterInput,
  passwordHash: string,
) {
  const user = await database.user.create({
    data: {
      email: input.email,
      passwordHash,
      firstName: input.firstName,
      lastName: input.lastName,
    },
  });
  const organization = await database.organization.create({
    data: { name: input.organizationName },
  });
  await database.membership.create({
    data: { userId: user.id, organizationId: organization.id, role: "GYM_ADMIN" },
  });
  return { user, organization };
}
