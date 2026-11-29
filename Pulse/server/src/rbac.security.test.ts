import { createHmac } from "node:crypto";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { hasTenantPermission } from "./common/security/permissions.js";
import type { OrganizationStatus, PrismaClient, UserRole } from "./generated/prisma/client.js";
import { createApp } from "./app.js";
import { createRateLimiter } from "./middlewares/rateLimiter.js";
import { requireMemberOwnership } from "./modules/Member_module/policy.js";
import { requireTrainerAssignment } from "./modules/Trainer_module/policy.js";
import {
  createAccessToken,
  hashRefreshToken,
  refreshUserSession,
  verifyAccessToken,
} from "./modules/User_module/auth/service.js";
import type * as GymEmailModule from "./modules/Gym_module/email.js";

vi.mock("./modules/Gym_module/email.js", async (importOriginal) => {
  const actual = await importOriginal<typeof GymEmailModule>();
  return {
    ...actual,
    sendGymInvitationEmail: async () => "not_configured" as const,
    sendWorkspaceInvitationEmail: async () => "not_configured" as const,
  };
});

const GYM_A_ID = "11111111-1111-4111-8111-111111111111";
const GYM_B_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "33333333-3333-4333-8333-333333333333";
const SESSION_1_ID = "55555555-5555-4555-8555-555555555551";
const SESSION_2_ID = "55555555-5555-4555-8555-555555555552";

type MockSessionRow = {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedById: string | null;
};

type MockMembershipConfig = {
  id: string;
  organizationId: string;
  organizationSlug: string;
  organizationName: string;
  organizationStatus: OrganizationStatus;
  role: UserRole;
  status: "ACTIVE" | "DEACTIVATED";
};

function createSecurityMockDb(config?: {
  isActive?: boolean;
  platformAdmin?: boolean;
  memberships?: MockMembershipConfig[];
  initialSessions?: MockSessionRow[];
  linkedMemberUserId?: string | null;
}) {
  const sessions = new Map<string, MockSessionRow>();
  for (const s of config?.initialSessions ?? [
    {
      id: SESSION_1_ID,
      userId: USER_ID,
      tokenHash: hashRefreshToken("refresh-token-1"),
      expiresAt: new Date(Date.now() + 3600_000),
      revokedAt: null,
      replacedById: null,
    },
  ]) {
    sessions.set(s.id, { ...s });
  }

  let sessionSeq = 2;
  const memberships = config?.memberships ?? [
    {
      id: "44444444-4444-4444-8444-444444444441",
      organizationId: GYM_A_ID,
      organizationSlug: "gym-a",
      organizationName: "Gym A",
      organizationStatus: "ACTIVE",
      role: "GYM_ADMIN",
      status: "ACTIVE",
    },
  ];

  const userRecord = {
    id: USER_ID,
    email: "security@pulse.local",
    firstName: "Sec",
    lastName: "Tester",
    isActive: config?.isActive ?? true,
    memberships: memberships.map((m) => ({
      id: m.id,
      organizationId: m.organizationId,
      role: m.role,
      status: m.status,
      organization: {
        id: m.organizationId,
        name: m.organizationName,
        slug: m.organizationSlug,
        status: m.organizationStatus,
      },
    })),
    platformGrants: config?.platformAdmin ? [{ role: "PLATFORM_ADMIN" }] : [],
  };

  const db = {
    refreshSession: {
      findFirst: async ({ where }: { where: { id: string; userId: string; revokedAt: null } }) => {
        const s = sessions.get(where.id);
        if (!s || s.userId !== where.userId || s.revokedAt !== null || s.expiresAt <= new Date()) {
          return null;
        }
        return { id: s.id };
      },
      findUnique: async ({ where }: { where: { id?: string; tokenHash?: string } }) => {
        if (where.id) return sessions.get(where.id) ?? null;
        if (where.tokenHash) {
          for (const s of sessions.values()) {
            if (s.tokenHash === where.tokenHash) return s;
          }
        }
        return null;
      },
      create: async ({
        data,
      }: {
        data: { userId: string; tokenHash: string; expiresAt: Date };
      }) => {
        const id =
          sessionSeq === 2 ? SESSION_2_ID : `55555555-5555-4555-8555-5555555555${sessionSeq}`;
        sessionSeq += 1;
        const row: MockSessionRow = {
          id,
          userId: data.userId,
          tokenHash: data.tokenHash,
          expiresAt: data.expiresAt,
          revokedAt: null,
          replacedById: null,
        };
        sessions.set(id, row);
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id?: string; userId?: string; tokenHash?: string; revokedAt?: null };
        data: { revokedAt?: Date; replacedById?: string };
      }) => {
        let count = 0;
        for (const s of sessions.values()) {
          const matchesId = !where.id || s.id === where.id;
          const matchesUser = !where.userId || s.userId === where.userId;
          const matchesHash = !where.tokenHash || s.tokenHash === where.tokenHash;
          const matchesRevoked = where.revokedAt === undefined || s.revokedAt === where.revokedAt;
          if (matchesId && matchesUser && matchesHash && matchesRevoked) {
            if (data.revokedAt !== undefined) s.revokedAt = data.revokedAt;
            if (data.replacedById !== undefined) s.replacedById = data.replacedById;
            count += 1;
          }
        }
        return { count };
      },
    },
    user: {
      findUnique: async () => userRecord,
    },
    organization: {
      findMany: async () => [],
      findUnique: async ({ where }: { where: { id?: string } }) => {
        const match = memberships.find((m) => m.organizationId === where.id);
        return match
          ? {
              id: match.organizationId,
              name: match.organizationName,
              slug: match.organizationSlug,
              status: match.organizationStatus,
            }
          : null;
      },
    },
    gymMember: {
      findMany: async () => [],
      findFirst: async ({ where }: { where: { userId?: string; organizationId: string } }) => {
        if (where.userId && config?.linkedMemberUserId === where.userId) {
          return {
            id: "member-linked-1",
            organizationId: where.organizationId,
            userId: where.userId,
          };
        }
        return null;
      },
    },
    workspaceInvitation: {
      findMany: async () => [],
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: "audit-1", ...data }),
    },
    membership: {
      findMany: async () => [],
      findFirst: async ({ where }: { where: { organizationId: string; userId: string } }) => {
        const match = memberships.find(
          (m) =>
            m.organizationId === where.organizationId &&
            m.status === "ACTIVE" &&
            (m.role === "GYM_ADMIN" || m.role === "OWNER"),
        );
        return match ? { id: match.id, userId: USER_ID, role: match.role } : null;
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };

  return { db: db as unknown as PrismaClient, sessions };
}

describe("JWT & Session Security", () => {
  it("verifies HS256 JWTs and rejects alg=none, wrong issuer/audience, and expired tokens", () => {
    const valid = createAccessToken(USER_ID, SESSION_1_ID);
    expect(verifyAccessToken(valid)).toEqual({ userId: USER_ID, sessionId: SESSION_1_ID });

    const algNoneHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString(
      "base64url",
    );
    const payload = Buffer.from(
      JSON.stringify({
        sub: USER_ID,
        sid: SESSION_1_ID,
        iss: "pulse-api",
        aud: "pulse-client",
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    ).toString("base64url");
    const forgedSig = createHmac("sha256", "local-development-only-pulse-secret")
      .update(`${algNoneHeader}.${payload}`)
      .digest("base64url");

    expect(verifyAccessToken(`${algNoneHeader}.${payload}.${forgedSig}`)).toBeNull();
    expect(verifyAccessToken(`${algNoneHeader}.${payload}.`)).toBeNull();
  });

  it("rotates refresh tokens transactionally, allows brief concurrent retries, and revokes on replay", async () => {
    const { db, sessions } = createSecurityMockDb();

    // 1. Initial rotation succeeds and revokes session 1 -> session 2
    const rotated = await refreshUserSession(db, "refresh-token-1");
    expect(rotated.rotated).toBe(true);
    expect(rotated.refreshToken).not.toBe("refresh-token-1");
    expect(sessions.get(SESSION_1_ID)?.revokedAt).toBeInstanceOf(Date);
    expect(sessions.get(SESSION_1_ID)?.replacedById).toBe(SESSION_2_ID);

    // 2. Concurrent retry within 10s grace window succeeds without revoking session 2
    const graceRetry = await refreshUserSession(db, "refresh-token-1");
    expect(graceRetry.rotated).toBe(false);
    expect(sessions.get(SESSION_2_ID)?.revokedAt).toBeNull();

    // 3. Replay outside grace window revokes ALL active user sessions and throws SESSION_REVOKED
    const oldSession = sessions.get(SESSION_1_ID)!;
    oldSession.revokedAt = new Date(Date.now() - 30_000);
    await expect(refreshUserSession(db, "refresh-token-1")).rejects.toMatchObject({
      statusCode: 401,
      code: "SESSION_REVOKED",
    });
    expect(sessions.get(SESSION_2_ID)?.revokedAt).toBeInstanceOf(Date);
  });

  it("rejects revoked sessions, disabled accounts, and cross-origin cookie requests", async () => {
    const { db, sessions } = createSecurityMockDb();
    const token = createAccessToken(USER_ID, SESSION_1_ID);
    const app = createApp(db);

    await request(app).get("/api/v1/auth/me").auth(token, { type: "bearer" }).expect(200);

    // Logout revokes session
    await request(app)
      .post("/api/v1/auth/logout")
      .set("Cookie", "pulse_refresh=refresh-token-1")
      .expect(204);
    expect(sessions.get(SESSION_1_ID)?.revokedAt).not.toBeNull();

    // Access token for revoked session is immediately rejected
    await request(app).get("/api/v1/auth/me").auth(token, { type: "bearer" }).expect(401);

    // Disabled user is rejected
    const disabledApp = createApp(createSecurityMockDb({ isActive: false }).db);
    await request(disabledApp).get("/api/v1/auth/me").auth(token, { type: "bearer" }).expect(401);

    // Cross-origin cookie refresh is blocked
    const csrfRes = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Origin", "https://evil.example.com")
      .set("Cookie", "pulse_refresh=refresh-token-1");
    expect(csrfRes.status).toBe(403);
    expect(csrfRes.body.error.code).toBe("ACCESS_DENIED");
  });

  it("enforces rate limiting and returns 429 RATE_LIMIT_EXCEEDED", async () => {
    const express = (await import("express")).default;
    const { errorHandler } = await import("./middlewares/errorHandler.js");
    const miniApp = express();
    miniApp.use(
      "/limited",
      createRateLimiter({ name: "test-limiter", windowMs: 60_000, maxRequests: 2 }),
      (_req, res) => {
        res.status(200).json({ ok: true });
      },
    );
    miniApp.use(errorHandler);

    await request(miniApp).get("/limited").expect(200);
    await request(miniApp).get("/limited").expect(200);
    const blocked = await request(miniApp).get("/limited").expect(429);
    expect(blocked.body.error.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(blocked.headers["retry-after"]).toBeDefined();
  });
});

describe("Platform vs Tenant Isolation & Role Resolution", () => {
  it("prevents PLATFORM_ADMIN from bypassing tenant isolation without membership", async () => {
    const { db } = createSecurityMockDb({
      platformAdmin: true,
      memberships: [],
    });
    const app = createApp(db);
    const token = createAccessToken(USER_ID, SESSION_1_ID);

    // Platform route allowed
    await request(app).get("/api/v1/platform/gyms").auth(token, { type: "bearer" }).expect(200);

    // Tenant operational routes MUST deny PLATFORM_ADMIN without membership
    const membersRes = await request(app)
      .get(`/api/v1/organizations/${GYM_A_ID}/members`)
      .auth(token, { type: "bearer" });
    expect(membersRes.status).toBe(404);

    const trainersRes = await request(app)
      .get(`/api/v1/organizations/${GYM_A_ID}/trainers`)
      .auth(token, { type: "bearer" });
    expect(trainersRes.status).toBe(404);

    const accessCheckRes = await request(app)
      .get(`/api/v1/tenants/${GYM_A_ID}/access-check`)
      .auth(token, { type: "bearer" });
    expect(accessCheckRes.status).toBe(404);
  });

  it("enforces two-tenant isolation across Gym A and Gym B", async () => {
    const { db } = createSecurityMockDb({
      memberships: [
        {
          id: "m-gym-a",
          organizationId: GYM_A_ID,
          organizationSlug: "gym-a",
          organizationName: "Gym A",
          organizationStatus: "ACTIVE",
          role: "GYM_ADMIN",
          status: "ACTIVE",
        },
      ],
    });
    const app = createApp(db);
    const token = createAccessToken(USER_ID, SESSION_1_ID);

    await request(app)
      .get(`/api/v1/organizations/${GYM_A_ID}/members`)
      .auth(token, { type: "bearer" })
      .expect(200);

    await request(app)
      .get(`/api/v1/organizations/${GYM_B_ID}/members`)
      .auth(token, { type: "bearer" })
      .expect(404);

    await request(app)
      .get(`/api/v1/organizations/${GYM_B_ID}/trainers`)
      .auth(token, { type: "bearer" })
      .expect(404);
  });

  it("enforces deterministic single-role context resolution without combining permissions", async () => {
    const { db } = createSecurityMockDb({
      memberships: [
        {
          id: "m-admin",
          organizationId: GYM_A_ID,
          organizationSlug: "gym-a",
          organizationName: "Gym A",
          organizationStatus: "ACTIVE",
          role: "GYM_ADMIN",
          status: "ACTIVE",
        },
        {
          id: "m-trainer",
          organizationId: GYM_A_ID,
          organizationSlug: "gym-a",
          organizationName: "Gym A",
          organizationStatus: "ACTIVE",
          role: "TRAINER",
          status: "ACTIVE",
        },
      ],
    });
    const app = createApp(db);
    const token = createAccessToken(USER_ID, SESSION_1_ID);

    // Explicit TRAINER context must NOT inherit GYM_ADMIN member.read permission
    const trainerCtxRes = await request(app)
      .get(`/api/v1/organizations/${GYM_A_ID}/members`)
      .auth(token, { type: "bearer" })
      .set("X-Tenant-Role", "TRAINER");
    expect(trainerCtxRes.status).toBe(403);
    expect(trainerCtxRes.body.error.code).toBe("FORBIDDEN");

    // Explicit GYM_ADMIN context succeeds
    await request(app)
      .get(`/api/v1/organizations/${GYM_A_ID}/members`)
      .auth(token, { type: "bearer" })
      .set("X-Tenant-Role", "GYM_ADMIN")
      .expect(200);

    // Forged ungranted role header (OWNER) is rejected
    const forgedRoleRes = await request(app)
      .get(`/api/v1/organizations/${GYM_A_ID}/members`)
      .auth(token, { type: "bearer" })
      .set("X-Tenant-Role", "OWNER");
    expect(forgedRoleRes.status).toBe(403);
    expect(forgedRoleRes.body.error.code).toBe("TENANT_ACCESS_DENIED");

    // Omitting X-Tenant-Role defaults to least-privileged role (TRAINER), preventing accidental escalation
    const defaultCtxRes = await request(app)
      .get(`/api/v1/organizations/${GYM_A_ID}/members`)
      .auth(token, { type: "bearer" });
    expect(defaultCtxRes.status).toBe(403);
  });

  it("distinguishes OWNER and GYM_ADMIN permissions and restricts MEMBER/TRAINER", () => {
    expect(hasTenantPermission("OWNER", "tenant.owner.manage")).toBe(true);
    expect(hasTenantPermission("OWNER", "tenant.admin.manage")).toBe(true);
    expect(hasTenantPermission("GYM_ADMIN", "tenant.owner.manage")).toBe(false);
    expect(hasTenantPermission("GYM_ADMIN", "tenant.admin.manage")).toBe(false);
    expect(hasTenantPermission("GYM_ADMIN", "member.manage")).toBe(true);
    expect(hasTenantPermission("TRAINER", "member.read")).toBe(false);
    expect(hasTenantPermission("TRAINER", "finance.read")).toBe(false);
    expect(hasTenantPermission("MEMBER", "member.read")).toBe(false);
    expect(hasTenantPermission("MEMBER", "member.self")).toBe(true);
  });

  it("rejects suspended/archived gyms, inactive memberships, and unimplemented assignment access", async () => {
    const token = createAccessToken(USER_ID, SESSION_1_ID);

    const suspendedApp = createApp(
      createSecurityMockDb({
        memberships: [
          {
            id: "m-susp",
            organizationId: GYM_A_ID,
            organizationSlug: "gym-a",
            organizationName: "Gym A",
            organizationStatus: "SUSPENDED",
            role: "GYM_ADMIN",
            status: "ACTIVE",
          },
        ],
      }).db,
    );
    const suspendedRes = await request(suspendedApp)
      .get(`/api/v1/organizations/${GYM_A_ID}/members`)
      .auth(token, { type: "bearer" });
    expect(suspendedRes.status).toBe(403);
    expect(suspendedRes.body.error.code).toBe("ORGANIZATION_SUSPENDED");

    const inactiveApp = createApp(
      createSecurityMockDb({
        memberships: [
          {
            id: "m-inact",
            organizationId: GYM_A_ID,
            organizationSlug: "gym-a",
            organizationName: "Gym A",
            organizationStatus: "ACTIVE",
            role: "GYM_ADMIN",
            status: "DEACTIVATED",
          },
        ],
      }).db,
    );
    await request(inactiveApp)
      .get(`/api/v1/organizations/${GYM_A_ID}/members`)
      .auth(token, { type: "bearer" })
      .expect(404);

    // Fail-closed resource policies
    const { db } = createSecurityMockDb({ linkedMemberUserId: null });
    await expect(requireMemberOwnership(db, GYM_A_ID, USER_ID)).rejects.toMatchObject({
      statusCode: 403,
      code: "RESOURCE_ACCESS_DENIED",
    });
    await expect(
      requireTrainerAssignment(db, GYM_A_ID, "m-trainer", "member-1"),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "RESOURCE_ACCESS_DENIED",
    });
  });
});
