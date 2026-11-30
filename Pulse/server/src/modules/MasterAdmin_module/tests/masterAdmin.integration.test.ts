import { readFileSync } from "node:fs";
import path from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../../app.js";
import type {
  OrganizationStatus,
  PrismaClient,
  UserRole,
} from "../../../generated/prisma/client.js";
import { createAccessToken } from "../../User_module/auth/service.js";
import { getMasterAdminContext } from "../controller.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const SESSION_ID = "55555555-5555-4555-8555-555555555555";
const ORG_ID = "22222222-2222-4222-8222-222222222222";

function buildMasterAdminMockDb(options?: {
  isPlatformAdmin?: boolean;
  isActive?: boolean;
  sessionRevoked?: boolean;
  tenantRole?: UserRole;
  organizationStatus?: OrganizationStatus;
}) {
  const now = new Date("2026-11-30T09:00:00.000Z");

  return {
    refreshSession: {
      findFirst: async () => (options?.sessionRevoked ? null : { id: SESSION_ID }),
    },
    user: {
      findUnique: async () => ({
        id: USER_ID,
        email: "master@pulse.local",
        firstName: "Avery",
        lastName: "Stone",
        isActive: options?.isActive ?? true,
        memberships: options?.tenantRole
          ? [
              {
                id: "m-1",
                organizationId: ORG_ID,
                role: options.tenantRole,
                status: "ACTIVE",
                organization: {
                  id: ORG_ID,
                  name: "Iron Pulse",
                  slug: "iron-pulse",
                  status: options.organizationStatus ?? "ACTIVE",
                },
              },
            ]
          : [],
        platformGrants: options?.isPlatformAdmin ? [{ role: "PLATFORM_ADMIN" }] : [],
      }),
    },
    organization: {
      findMany: async () => [
        {
          id: ORG_ID,
          name: "Iron Pulse",
          slug: "iron-pulse",
          status: "ACTIVE",
          createdAt: now,
          updatedAt: now,
          gymInvitations: [
            {
              email: "owner@ironpulse.local",
              status: "ACCEPTED",
              expiresAt: now,
            },
          ],
        },
      ],
    },
    auditLog: {
      findMany: async () => [],
      count: async () => 0,
      findFirst: async () => null,
    },
  } as unknown as PrismaClient;
}

describe("MasterAdmin_module Integration & Modular Boundaries", () => {
  const token = createAccessToken(USER_ID, SESSION_ID);

  it("enforces authentication and platform grants on GET /api/v1/platform/me", async () => {
    const platformApp = createApp(buildMasterAdminMockDb({ isPlatformAdmin: true }));

    const unauth = await request(platformApp).get("/api/v1/platform/me");
    expect(unauth.status).toBe(401);

    for (const tenantRole of ["GYM_ADMIN", "TRAINER", "MEMBER"] as const) {
      const deniedApp = createApp(buildMasterAdminMockDb({ isPlatformAdmin: false, tenantRole }));
      const denied = await request(deniedApp)
        .get("/api/v1/platform/me")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Role", "PLATFORM_ADMIN")
        .set("X-Role", "PLATFORM_ADMIN");

      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe("PLATFORM_ACCESS_REQUIRED");
    }

    const revokedSessionApp = createApp(
      buildMasterAdminMockDb({ isPlatformAdmin: true, sessionRevoked: true }),
    );
    const revokedResponse = await request(revokedSessionApp)
      .get("/api/v1/platform/me")
      .set("Authorization", `Bearer ${token}`);
    expect(revokedResponse.status).toBe(401);

    const grantedResponse = await request(platformApp)
      .get("/api/v1/platform/me")
      .set("Authorization", `Bearer ${token}`);

    expect(grantedResponse.status).toBe(200);
    expect(grantedResponse.headers["cache-control"]).toBe("no-store");
    expect(grantedResponse.body.success).toBe(true);
    expect(grantedResponse.body.data).toMatchObject({
      id: USER_ID,
      displayName: "Avery Stone",
      firstName: "Avery",
      lastName: "Stone",
      email: "master@pulse.local",
      isActive: true,
      role: "PLATFORM_ADMIN",
      roles: ["PLATFORM_ADMIN"],
      capabilities: {
        canManageGyms: true,
        canInviteGyms: true,
        canArchiveGyms: true,
        canReadAuditLogs: true,
        canReadCacheMetrics: true,
      },
    });
    expect(grantedResponse.body.data.permissions).toContain("platform.gym.create");
    expect(grantedResponse.body.data.permissions).toContain("platform.audit.read");
    expect(grantedResponse.body.data.passwordHash).toBeUndefined();
  });

  it("mounts /gyms, /audit-logs, and /cache cleanly under /api/v1/platform without breaking RBAC", async () => {
    const platformApp = createApp(buildMasterAdminMockDb({ isPlatformAdmin: true }));
    const gymAdminApp = createApp(
      buildMasterAdminMockDb({ isPlatformAdmin: false, tenantRole: "GYM_ADMIN" }),
    );

    const gymsRes = await request(platformApp)
      .get("/api/v1/platform/gyms")
      .set("Authorization", `Bearer ${token}`);
    expect(gymsRes.status).toBe(200);
    expect(gymsRes.body.data).toHaveLength(1);

    const auditRes = await request(platformApp)
      .get("/api/v1/platform/audit-logs")
      .set("Authorization", `Bearer ${token}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data).toEqual([]);

    const cacheRes = await request(platformApp)
      .get("/api/v1/platform/cache/metrics")
      .set("Authorization", `Bearer ${token}`);
    expect(cacheRes.status).toBe(200);
    expect(cacheRes.body.data).toHaveProperty("health");
    expect(cacheRes.body.data).toHaveProperty("metrics");
    expect(cacheRes.body.data.metrics).toHaveProperty("hits");

    for (const pathUrl of [
      "/api/v1/platform/gyms",
      "/api/v1/platform/audit-logs",
      "/api/v1/platform/cache/metrics",
    ]) {
      const denied = await request(gymAdminApp)
        .get(pathUrl)
        .set("Authorization", `Bearer ${token}`);
      expect(denied.status).toBe(403);
    }
  });

  it("enforces tenant isolation: PLATFORM_ADMIN cannot access tenant routes without gym membership", async () => {
    const platformOnlyApp = createApp(buildMasterAdminMockDb({ isPlatformAdmin: true }));

    const tenantRes = await request(platformOnlyApp)
      .get(`/api/v1/organizations/${ORG_ID}/members`)
      .set("Authorization", `Bearer ${token}`);

    expect(tenantRes.status).toBe(404);
    expect(tenantRes.body.error.code).toBe("NOT_FOUND");
  });

  it("forwards controller errors to Express next() explicitly", async () => {
    const errors: unknown[] = [];
    await getMasterAdminContext({} as never, {} as never, (error?: unknown) => {
      errors.push(error);
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ statusCode: 503, code: "DATABASE_UNAVAILABLE" });
  });

  it("preserves modular monolith boundaries without duplicate mounts or circular imports", () => {
    const serverSrcDir = path.resolve(import.meta.dirname, "../../..");
    const appSource = readFileSync(path.join(serverSrcDir, "app.ts"), "utf8");

    expect(appSource).toContain(
      'application.use("/api/v1/platform", createMasterAdminRoutes(database));',
    );
    expect(appSource).not.toContain("/api/v1/platform/gyms");
    expect(appSource).not.toContain("/api/v1/platform/audit-logs");
    expect(appSource).not.toContain("/api/v1/platform/cache");

    const masterAdminDir = path.resolve(import.meta.dirname, "..");
    for (const file of [
      "route.ts",
      "controller.ts",
      "service.ts",
      "policy.ts",
      "schema.ts",
      "types.ts",
    ]) {
      const source = readFileSync(path.join(masterAdminDir, file), "utf8");
      expect(source).not.toContain("Member_module");
      expect(source).not.toContain("Trainer_module");
      expect(source).not.toContain("redis.client");
    }

    for (const moduleName of [
      "Gym_module",
      "Audit_module",
      "User_module",
      "Member_module",
      "Trainer_module",
    ]) {
      for (const file of ["index.ts", "route.ts", "service.ts"]) {
        const filePath = path.join(serverSrcDir, "modules", moduleName, file);
        const source = readFileSync(filePath, "utf8");
        expect(source).not.toContain("MasterAdmin_module");
      }
    }
  });
});
