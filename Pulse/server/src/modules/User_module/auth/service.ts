import { createHmac, randomBytes, scrypt as nodeScrypt, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { promisify } from "node:util";
import { invalidatePlatformGymsCache } from "../../../common/cache/index.js";
import { logSecurityEvent } from "../../../common/security/securityLogger.js";
import { AppError, type ErrorDetails } from "../../../errors/AppError.js";
import { Prisma, type PrismaClient } from "../../../generated/prisma/client.js";
import {
  AUDIT_ACTIONS,
  AUDIT_RESOURCE_TYPES,
  recordAuditEvent,
  recordBestEffortSecurityAudit,
  type RequestAuditContext,
} from "../../Audit_module/index.js";
import {
  createUserSession,
  createUserWithGym,
  deleteExpiredSessions,
  findActiveSession,
  findSessionByHash,
  findSessionById,
  findUserByEmail,
  findUserContext,
  markSessionRotated,
  revokeAllUserSessions,
  revokeRefreshToken,
  revokeSessionById,
  type UserDatabase,
} from "../repository.js";
import type { LoginInput, RegisterInput, UserContext, UserSession, UserView } from "../types.js";

const scrypt = promisify(nodeScrypt);
const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REFRESH_REUSE_GRACE_MS = 10 * 1000;
const AUTH_ISSUER = process.env.AUTH_ISSUER ?? "pulse-api";
const AUTH_AUDIENCE = process.env.AUTH_AUDIENCE ?? "pulse-client";
export const REFRESH_COOKIE = "pulse_refresh";
export const AUTH_TRANSACTION_OPTIONS = { maxWait: 5_000, timeout: 15_000 };

class ConcurrentRotationSignal extends Error {
  constructor() {
    super("CONCURRENT_REFRESH_ROTATION");
  }
}

/**
 * Domain error for authentication and user operations; extends the shared AppError.
 */
export class UserError extends AppError {
  constructor(status: number, code: string, message: string, details?: ErrorDetails) {
    super(message, status, code, details);
  }
}

function secret(): string {
  const configured = process.env.AUTH_SECRET;
  if (process.env.NODE_ENV === "production") {
    if (!configured || configured.length < 32) {
      throw new Error("AUTH_SECRET must be set to at least 32 characters in production");
    }
  }
  return configured ?? "local-development-only-pulse-secret";
}

function encodeBase64Url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function signHs256(value: string): string {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

/**
 * Signs a short-lived HS256 JWT access token bound to a user ID and persisted session ID.
 */
export function createAccessToken(userId: string, sessionId: string): string {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const header = encodeBase64Url({ alg: "HS256", typ: "JWT" });
  const payload = encodeBase64Url({
    sub: userId,
    sid: sessionId,
    iss: AUTH_ISSUER,
    aud: AUTH_AUDIENCE,
    iat: nowSeconds,
    exp: nowSeconds + ACCESS_TTL_SECONDS,
  });
  const signingInput = `${header}.${payload}`;
  return `${signingInput}.${signHs256(signingInput)}`;
}

/**
 * Verifies an HS256 JWT access token, explicitly validating algorithm, issuer, audience, and expiry.
 * Also remains compatible with legacy 2-segment HMAC tokens only if explicitly unsupported -> rejected.
 */
export function verifyAccessToken(token: string): { userId: string; sessionId: string } | null {
  const segments = token.split(".");
  if (segments.length !== 3) return null;
  const [headerSegment, payloadSegment, signatureSegment] = segments;
  if (!headerSegment || !payloadSegment || !signatureSegment) return null;

  const signingInput = `${headerSegment}.${payloadSegment}`;
  const expected = Buffer.from(signHs256(signingInput));
  const actual = Buffer.from(signatureSegment);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  try {
    const header = JSON.parse(Buffer.from(headerSegment, "base64url").toString("utf8")) as {
      alg?: string;
      typ?: string;
    };
    if (header.alg !== "HS256" || header.typ !== "JWT") return null;

    const decoded = JSON.parse(Buffer.from(payloadSegment, "base64url").toString("utf8")) as {
      sub?: string;
      sid?: string;
      iss?: string;
      aud?: string;
      exp?: number;
    };

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (
      !decoded.sub ||
      !decoded.sid ||
      decoded.iss !== AUTH_ISSUER ||
      decoded.aud !== AUTH_AUDIENCE ||
      typeof decoded.exp !== "number" ||
      decoded.exp <= nowSeconds
    ) {
      return null;
    }

    return { userId: decoded.sub, sessionId: decoded.sid };
  } catch {
    return null;
  }
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (stored.startsWith("$2a$") || stored.startsWith("$2b$") || stored.startsWith("$2y$")) {
    return bcrypt.compare(password, stored);
  }
  const [algorithm, salt, keyHex] = stored.split(":");
  if (algorithm !== "scrypt" || !salt || !keyHex) return false;
  const key = (await scrypt(password, salt, 64)) as Buffer;
  const expected = Buffer.from(keyHex, "hex");
  return expected.length === key.length && timingSafeEqual(expected, key);
}

export function hashRefreshToken(token: string): string {
  return hashOpaqueToken(token);
}

export function hashOpaqueToken(token: string): string {
  return createHmac("sha256", secret()).update(token).digest("hex");
}

function newRefreshToken(): string {
  return randomBytes(48).toString("base64url");
}

export function refreshCookie(token: string, maxAge = REFRESH_TTL_MS): string {
  return `${REFRESH_COOKIE}=${token}; Max-Age=${Math.floor(maxAge / 1000)}; Path=/api/v1/auth; HttpOnly; SameSite=Lax${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}

export function clearedRefreshCookie(): string {
  return `${REFRESH_COOKIE}=; Max-Age=0; Path=/api/v1/auth; HttpOnly; SameSite=Lax${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}

export function readRefreshToken(cookieHeader?: string): string | null {
  return (
    cookieHeader
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${REFRESH_COOKIE}=`))
      ?.slice(REFRESH_COOKIE.length + 1) ?? null
  );
}

function userView(user: {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}): UserView {
  return { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName };
}

export async function loadUserContext(
  database: UserDatabase,
  userId: string,
): Promise<UserContext | null> {
  const user = await findUserContext(database, userId);
  if (!user || !user.isActive) return null;

  const activeMemberships = user.memberships.filter((membership) => membership.status === "ACTIVE");
  const suspendedOrganizationIds = activeMemberships
    .filter((membership) => membership.organization.status === "SUSPENDED")
    .map((membership) => membership.organizationId);

  return {
    user: userView(user),
    memberships: activeMemberships
      .filter(
        (membership) =>
          membership.organization.status !== "SUSPENDED" &&
          membership.organization.status !== "ARCHIVED",
      )
      .map((membership) => ({
        id: membership.id,
        organizationId: membership.organizationId,
        organizationSlug: membership.organization.slug,
        organizationName: membership.organization.name,
        organizationStatus: membership.organization.status,
        role: membership.role,
        status: membership.status,
      }))
      .sort((left, right) => left.id.localeCompare(right.id)),
    platformRoles: user.platformGrants.map((grant) => grant.role),
    suspendedOrganizationIds,
  };
}

export async function registerUser(
  database: PrismaClient,
  input: RegisterInput,
  auditContext?: RequestAuditContext,
): Promise<UserSession> {
  if (process.env.ALLOW_PUBLIC_GYM_REGISTRATION === "false") {
    throw new AppError(
      "Public gym registration is disabled. Request an invitation from an administrator.",
      403,
      "ACCESS_DENIED",
    );
  }

  const passwordHash = await hashPassword(input.password);
  try {
    const session = await database.$transaction(async (tx) => {
      const { user, organization } = await createUserWithGym(tx, input, passwordHash);
      const context = await requiredUserContext(tx, user.id);

      await recordAuditEvent(tx, {
        scope: "PLATFORM",
        organizationId: organization.id,
        actorUserId: user.id,
        actorRole: "GYM_ADMIN",
        actorDisplayName: `${input.firstName} ${input.lastName}`,
        action: AUDIT_ACTIONS.GYM_CREATED,
        resourceType: AUDIT_RESOURCE_TYPES.GYM,
        resourceId: organization.id,
        resourceLabel: organization.name,
        description: "Self-service gym workspace registered.",
        newValue: {
          name: organization.name,
          status: organization.status,
        },
        ...auditContext,
      });

      return issueUserSession(tx, context);
    }, AUTH_TRANSACTION_OPTIONS);

    await invalidatePlatformGymsCache();
    return session;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError(
        "An account already uses this email. Sign in instead.",
        409,
        "EMAIL_IN_USE",
      );
    }
    throw error;
  }
}

export async function requiredUserContext(
  database: UserDatabase,
  userId: string,
): Promise<UserContext> {
  const context = await loadUserContext(database, userId);
  if (!context) {
    throw new AppError("This account is not active.", 403, "ACCOUNT_INACTIVE");
  }
  return context;
}

export async function authenticatedSessionContext(
  database: UserDatabase,
  header?: string,
): Promise<{ context: UserContext; sessionId: string } | null> {
  const token = header?.startsWith("Bearer ") ? verifyAccessToken(header.slice(7)) : null;
  if (!token || !(await findActiveSession(database, token.sessionId, token.userId))) {
    return null;
  }
  const context = await loadUserContext(database, token.userId);
  if (!context) return null;
  return { context, sessionId: token.sessionId };
}

export async function authenticatedUserContext(
  database: UserDatabase,
  header?: string,
): Promise<UserContext | null> {
  const authenticated = await authenticatedSessionContext(database, header);
  return authenticated?.context ?? null;
}

export async function issueUserSession(
  database: UserDatabase,
  context: UserContext,
): Promise<UserSession> {
  const refreshToken = newRefreshToken();
  const session = await createUserSession(database, {
    userId: context.user.id,
    tokenHash: hashRefreshToken(refreshToken),
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
  });
  return {
    accessToken: createAccessToken(context.user.id, session.id),
    refreshToken,
    context,
    rotated: true,
  };
}

export async function loginUser(
  database: PrismaClient,
  input: LoginInput,
  auditContext?: RequestAuditContext,
): Promise<UserSession> {
  const user = await findUserByEmail(database, input.email);
  if (!user || !user.isActive || !(await verifyPassword(input.password, user.passwordHash))) {
    logSecurityEvent("AUTH_LOGIN_FAILED", {
      actorUserId: user?.id,
      code: "INVALID_CREDENTIALS",
      outcome: !user ? "user_not_found" : !user.isActive ? "account_inactive" : "invalid_password",
    });
    await recordBestEffortSecurityAudit(database, {
      scope: "PLATFORM",
      actorUserId: user?.id,
      actorDisplayName: user ? `${user.firstName} ${user.lastName}` : undefined,
      action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
      resourceType: AUDIT_RESOURCE_TYPES.SESSION,
      outcome: "FAILURE",
      severity: "WARNING",
      description: "Failed sign-in attempt.",
      metadata: {
        portal: input.portal ?? "gym",
        reason: !user ? "user_not_found" : !user.isActive ? "account_inactive" : "invalid_password",
      },
      ...auditContext,
    });
    throw new AppError("Email or password is incorrect.", 401, "INVALID_CREDENTIALS");
  }

  const context = await requiredUserContext(database, user.id);
  const displayName = `${context.user.firstName} ${context.user.lastName}`;
  if (input.portal === "platform" && !context.platformRoles.includes("PLATFORM_ADMIN")) {
    logSecurityEvent("AUTHORIZATION_DENIED", {
      actorUserId: user.id,
      code: "PLATFORM_ACCESS_REQUIRED",
      outcome: "portal_mismatch",
    });
    await recordBestEffortSecurityAudit(database, {
      scope: "PLATFORM",
      actorUserId: user.id,
      actorDisplayName: displayName,
      action: AUDIT_ACTIONS.AUTH_ACCESS_DENIED,
      resourceType: AUDIT_RESOURCE_TYPES.SESSION,
      outcome: "DENIED",
      severity: "WARNING",
      description: "Unauthorized Pulse Control sign-in attempt.",
      ...auditContext,
    });
    throw new AppError(
      "This account is not authorized for Pulse Control.",
      403,
      "PLATFORM_ACCESS_REQUIRED",
    );
  }

  if (
    input.gymAddress &&
    !context.memberships.some(
      (membership) =>
        membership.organizationSlug === input.gymAddress ||
        membership.organizationId === input.gymAddress,
    )
  ) {
    logSecurityEvent("AUTHORIZATION_DENIED", {
      actorUserId: user.id,
      code: "GYM_ACCESS_REQUIRED",
      outcome: "gym_access_denied",
    });
    await recordBestEffortSecurityAudit(database, {
      scope: "PLATFORM",
      actorUserId: user.id,
      actorDisplayName: displayName,
      action: AUDIT_ACTIONS.AUTH_ACCESS_DENIED,
      resourceType: AUDIT_RESOURCE_TYPES.SESSION,
      outcome: "DENIED",
      severity: "WARNING",
      description: "Sign-in denied for requested gym workspace.",
      ...auditContext,
    });
    throw new AppError(
      "This account does not have access to the selected gym.",
      403,
      "GYM_ACCESS_REQUIRED",
    );
  }

  if (input.portal !== "platform" && context.memberships.length === 0) {
    logSecurityEvent("AUTHORIZATION_DENIED", {
      actorUserId: user.id,
      code: "GYM_ACCESS_REQUIRED",
      outcome: "no_active_gym_membership",
    });
    await recordBestEffortSecurityAudit(database, {
      scope: "PLATFORM",
      actorUserId: user.id,
      actorDisplayName: displayName,
      action: AUDIT_ACTIONS.AUTH_ACCESS_DENIED,
      resourceType: AUDIT_RESOURCE_TYPES.SESSION,
      outcome: "DENIED",
      severity: "WARNING",
      description: "Sign-in attempted with no active gym workspace membership.",
      ...auditContext,
    });
    throw new AppError(
      "This account is not attached to a gym workspace.",
      403,
      "GYM_ACCESS_REQUIRED",
    );
  }

  const session = await issueUserSession(database, context);
  const matchedMembership = input.gymAddress
    ? context.memberships.find(
        (m) => m.organizationSlug === input.gymAddress || m.organizationId === input.gymAddress,
      )
    : context.memberships[0];

  await recordBestEffortSecurityAudit(database, {
    scope: input.portal === "platform" ? "PLATFORM" : "TENANT",
    organizationId: input.portal === "platform" ? undefined : matchedMembership?.organizationId,
    actorUserId: user.id,
    actorRole: input.portal === "platform" ? "PLATFORM_ADMIN" : matchedMembership?.role,
    actorDisplayName: displayName,
    action: AUDIT_ACTIONS.AUTH_LOGIN_SUCCESS,
    resourceType: AUDIT_RESOURCE_TYPES.SESSION,
    outcome: "SUCCESS",
    severity: "INFO",
    description:
      input.portal === "platform"
        ? "Master Admin signed into Pulse Control."
        : "User signed into gym workspace.",
    metadata: { portal: input.portal ?? "gym" },
    ...auditContext,
  });

  return session;
}

async function handleRevokedRefreshSession(
  database: PrismaClient,
  session: { id: string; userId: string; revokedAt: Date; replacedById: string | null },
  token: string,
  now: Date,
  auditContext?: RequestAuditContext,
): Promise<UserSession> {
  const elapsedMs = now.getTime() - session.revokedAt.getTime();
  if (session.replacedById && elapsedMs >= 0 && elapsedMs <= REFRESH_REUSE_GRACE_MS) {
    const replacement = await findSessionById(database, session.replacedById);
    if (replacement && !replacement.revokedAt && replacement.expiresAt > now) {
      const context = await requiredUserContext(database, session.userId);
      return {
        accessToken: createAccessToken(session.userId, replacement.id),
        refreshToken: token,
        context,
        rotated: false,
      };
    }
  }

  await revokeAllUserSessions(database, session.userId, now);
  logSecurityEvent("REFRESH_TOKEN_REUSE", {
    actorUserId: session.userId,
    sessionId: session.id,
    code: "SESSION_REVOKED",
    outcome: "all_sessions_revoked",
  });
  await recordBestEffortSecurityAudit(database, {
    scope: "PLATFORM",
    actorUserId: session.userId,
    action: AUDIT_ACTIONS.AUTH_REFRESH_TOKEN_REUSE_DETECTED,
    resourceType: AUDIT_RESOURCE_TYPES.SESSION,
    resourceId: session.id,
    outcome: "DENIED",
    severity: "CRITICAL",
    description: "Refresh token reuse detected outside grace window; all active sessions revoked.",
    ...auditContext,
  });
  throw new AppError(
    "Your session has been revoked. Please sign in again.",
    401,
    "SESSION_REVOKED",
  );
}

/**
 * Rotates an active refresh session transactionally, allowing a brief concurrency grace window
 * for simultaneous client retries while revoking user sessions on replay outside the grace window.
 */
export async function refreshUserSession(
  database: PrismaClient,
  token: string,
  auditContext?: RequestAuditContext,
): Promise<UserSession> {
  const now = new Date();
  const tokenHash = hashRefreshToken(token);
  const session = await findSessionByHash(database, tokenHash);

  if (!session || session.expiresAt <= now) {
    throw new AppError("Your session has expired.", 401, "SESSION_EXPIRED");
  }

  if (session.revokedAt) {
    return handleRevokedRefreshSession(
      database,
      {
        id: session.id,
        userId: session.userId,
        revokedAt: session.revokedAt,
        replacedById: session.replacedById,
      },
      token,
      now,
      auditContext,
    );
  }

  const context = await requiredUserContext(database, session.userId);
  const nextRefreshToken = newRefreshToken();
  const nextExpiresAt = new Date(now.getTime() + REFRESH_TTL_MS);

  try {
    const nextSession = await database.$transaction(async (tx) => {
      const created = await createUserSession(tx, {
        userId: session.userId,
        tokenHash: hashRefreshToken(nextRefreshToken),
        expiresAt: nextExpiresAt,
      });

      const rotated = await markSessionRotated(tx, session.id, created.id, now);
      if (rotated.count !== 1) {
        throw new ConcurrentRotationSignal();
      }

      return created;
    }, AUTH_TRANSACTION_OPTIONS);

    return {
      accessToken: createAccessToken(session.userId, nextSession.id),
      refreshToken: nextRefreshToken,
      context,
      rotated: true,
    };
  } catch (error) {
    if (error instanceof ConcurrentRotationSignal) {
      const latestSession = await findSessionByHash(database, tokenHash);
      if (latestSession?.revokedAt) {
        return handleRevokedRefreshSession(
          database,
          {
            id: latestSession.id,
            userId: latestSession.userId,
            revokedAt: latestSession.revokedAt,
            replacedById: latestSession.replacedById,
          },
          token,
          new Date(),
          auditContext,
        );
      }
      throw new AppError("Your session has expired.", 401, "SESSION_EXPIRED");
    }
    throw error;
  }
}

export async function logoutUser(
  database: PrismaClient,
  token: string,
  auditContext?: RequestAuditContext,
): Promise<void> {
  const now = new Date();
  const tokenHash = hashRefreshToken(token);
  const existing = await findSessionByHash(database, tokenHash);
  await revokeRefreshToken(database, tokenHash);

  if (existing?.replacedById) {
    await revokeSessionById(database, existing.replacedById, now);
  }

  if (existing) {
    logSecurityEvent("AUTH_SESSION_REVOKED", {
      actorUserId: existing.userId,
      sessionId: existing.id,
      outcome: "logout",
    });
    await recordBestEffortSecurityAudit(database, {
      scope: "PLATFORM",
      actorUserId: existing.userId,
      action: AUDIT_ACTIONS.AUTH_LOGOUT,
      resourceType: AUDIT_RESOURCE_TYPES.SESSION,
      resourceId: existing.id,
      outcome: "SUCCESS",
      severity: "INFO",
      description: "User signed out and revoked refresh session.",
      ...auditContext,
    });
  }
}

export function cleanupExpiredUserSessions(database: PrismaClient, cutoff = new Date()) {
  return deleteExpiredSessions(database, cutoff);
}
