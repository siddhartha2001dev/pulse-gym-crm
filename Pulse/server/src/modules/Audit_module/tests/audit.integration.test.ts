import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../../app.js";
import type { PrismaClient, UserRole } from "../../../generated/prisma/client.js";
import { createAccessToken } from "../../User_module/auth/service.js";
import type * as GymEmailModule from "../../Gym_module/email.js";

vi.mock("../../Gym_module/email.js", async (importOriginal) => {
  const actual = await importOriginal<typeof GymEmailModule>();
  return {
    ...actual,
    sendGymInvitationEmail: async () => "not_configured" as const,
    sendWorkspaceInvitationEmail: async () => "not_configured" as const,
  };
});

const USER_ID = "33333333-3333-4333-8333-333333333333";
const SESSION_ID = "55555555-5555-4555-8555-555555555555";
const ORG_ID = "11111111-1111-4111-8111-111111111111";
const PLATFORM_AUDIT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_AUDIT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function buildAuditMockDb(options?: { isPlatformAdmin?: boolean; tenantRole?: UserRole }) {
  const now = new Date("2026-11-29T18:00:00.000Z");
  const records = [
    {
      id: PLATFORM_AUDIT_ID,
      scope: "PLATFORM" as const,
      organizationId: ORG_ID,
      organization: { name: "Iron Pulse" },
      actorUserId: USER_ID,
      actorRole: "PLATFORM_ADMIN",
      actorDisplayName: "Pulse Master",
      action: "GYM_SUSPENDED",
      resourceType: "GYM",
      resourceId: ORG_ID,
      resourceLabel: "Iron Pulse",
      description: 'Suspended gym "Iron Pulse".',
      previousValue: { status: "ACTIVE" },
      newValue: { status: "SUSPENDED" },
      metadata: null,
      outcome: "SUCCESS" as const,
      severity: "WARNING" as const,
      requestId: "req-audit-001",
      createdAt: now,
    },
    {
      id: TENANT_AUDIT_ID,
      scope: "TENANT" as const,
      organizationId: ORG_ID,
      organization: { name: "Iron Pulse" },
      actorUserId: USER_ID,
      actorRole: "GYM_ADMIN",
      actorDisplayName: "Gym Admin",
      action: "MEMBER_CREATED",
      resourceType: "GYM_MEMBER",
      resourceId: "member-1",
      resourceLabel: "Maya Lin",
      description: "Created member PULSE-1234.",
      previousValue: null,
      newValue: { memberCode: "PULSE-1234", status: "ACTIVE" },
      metadata: null,
      outcome: "SUCCESS" as const,
      severity: "INFO" as const,
      requestId: "req-audit-002",
      createdAt: now,
    },
  ];

  const db = {
    refreshSession: {
      findFirst: async () => ({ id: SESSION_ID }),
    },
    user: {
      findUnique: async () => ({
        id: USER_ID,
        email: "actor@pulse.local",
        firstName: "Pulse",
        lastName: "Actor",
        isActive: true,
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
                  status: "ACTIVE",
                },
              },
            ]
          : [],
        platformGrants: options?.isPlatformAdmin ? [{ role: "PLATFORM_ADMIN" }] : [],
      }),
    },
    organization: {
      findMany: async () => [{ id: ORG_ID, name: "Iron Pulse", slug: "iron-pulse" }],
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) => {
        if (where.id === ORG_ID) {
          return { id: ORG_ID, name: "Iron Pulse", slug: "iron-pulse", status: "ACTIVE" };
        }
        return null;
      },
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: ORG_ID,
        name: "Iron Pulse",
        slug: "iron-pulse",
        status: (data.status as string) ?? "ACTIVE",
        createdAt: now,
        updatedAt: now,
      }),
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const created = {
          ...data,
          organization: data.organizationId ? { name: "Iron Pulse" } : null,
          createdAt: new Date(),
        };
        records.unshift(created as (typeof records)[number]);
        return created;
      },
      findMany: async ({
        where,
        distinct,
      }: {
        where?: { AND?: Array<Record<string, unknown>>; scope?: string };
        distinct?: string[];
      }) => {
        if (distinct?.includes("resourceType")) {
          return [{ resourceType: "GYM" }];
        }
        const scopeCondition = where?.AND?.find((c) => "scope" in c) as
          { scope?: string } | undefined;
        const actionCondition = where?.AND?.find((c) => "action" in c) as
          { action?: string } | undefined;
        return records.filter((r) => {
          if (scopeCondition?.scope && r.scope !== scopeCondition.scope) return false;
          if (actionCondition?.action && r.action !== actionCondition.action) return false;
          return true;
        });
      },
      count: async ({ where }: { where?: { AND?: Array<Record<string, unknown>> } }) => {
        const scopeCondition = where?.AND?.find((c) => "scope" in c) as
          { scope?: string } | undefined;
        const actionCondition = where?.AND?.find((c) => "action" in c) as
          { action?: string } | undefined;
        return records.filter((r) => {
          if (scopeCondition?.scope && r.scope !== scopeCondition.scope) return false;
          if (actionCondition?.action && r.action !== actionCondition.action) return false;
          return true;
        }).length;
      },
      findFirst: async ({ where }: { where: { id: string; scope: string } }) =>
        records.find((r) => r.id === where.id && r.scope === where.scope) ?? null,
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };

  return { db: db as unknown as PrismaClient, records };
}

describe("Platform Audit Logs API & RBAC", () => {
  const token = createAccessToken(USER_ID, SESSION_ID);

  it("enforces RBAC: rejects unauthenticated, GYM_ADMIN, TRAINER, and MEMBER callers", async () => {
    const { db: gymAdminDb } = buildAuditMockDb({ tenantRole: "GYM_ADMIN" });
    const gymAdminApp = createApp(gymAdminDb);

    await request(gymAdminApp).get("/api/v1/platform/audit-logs").expect(401);
    const forbiddenAdmin = await request(gymAdminApp)
      .get("/api/v1/platform/audit-logs")
      .auth(token, { type: "bearer" });
    expect(forbiddenAdmin.status).toBe(403);
    expect(forbiddenAdmin.body.error.code).toBe("PLATFORM_ACCESS_REQUIRED");

    const trainerApp = createApp(buildAuditMockDb({ tenantRole: "TRAINER" }).db);
    await request(trainerApp)
      .get("/api/v1/platform/audit-logs")
      .auth(token, { type: "bearer" })
      .expect(403);

    const memberApp = createApp(buildAuditMockDb({ tenantRole: "MEMBER" }).db);
    await request(memberApp)
      .get("/api/v1/platform/audit-logs")
      .auth(token, { type: "bearer" })
      .expect(403);
  });

  it("lists platform logs, prevents reading TENANT logs by ID, and validates queries", async () => {
    const { db } = buildAuditMockDb({ isPlatformAdmin: true });
    const app = createApp(db);

    const listRes = await request(app)
      .get("/api/v1/platform/audit-logs?page=1&limit=20&action=GYM_SUSPENDED")
      .auth(token, { type: "bearer" })
      .expect(200);

    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].action).toBe("GYM_SUSPENDED");
    expect(listRes.body.data[0].scope).toBe("PLATFORM");
    expect(listRes.body.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });

    const detailRes = await request(app)
      .get(`/api/v1/platform/audit-logs/${PLATFORM_AUDIT_ID}`)
      .auth(token, { type: "bearer" })
      .expect(200);
    expect(detailRes.body.data.previousValue).toEqual({ status: "ACTIVE" });
    expect(detailRes.body.data.newValue).toEqual({ status: "SUSPENDED" });

    // Master Admin MUST NOT retrieve TENANT-scoped audit log by direct ID lookup
    const tenantLookup = await request(app)
      .get(`/api/v1/platform/audit-logs/${TENANT_AUDIT_ID}`)
      .auth(token, { type: "bearer" });
    expect(tenantLookup.status).toBe(404);
    expect(tenantLookup.body.error.code).toBe("AUDIT_LOG_NOT_FOUND");

    const filterOptionsRes = await request(app)
      .get("/api/v1/platform/audit-logs/filter-options")
      .auth(token, { type: "bearer" })
      .expect(200);
    expect(filterOptionsRes.body.data.organizations).toHaveLength(1);

    // Invalid query parameters rejected
    await request(app)
      .get("/api/v1/platform/audit-logs?limit=500")
      .auth(token, { type: "bearer" })
      .expect(400);
    await request(app)
      .get("/api/v1/platform/audit-logs/not-a-uuid")
      .auth(token, { type: "bearer" })
      .expect(400);
  });

  it("creates platform audit records automatically when Master Admin updates gym lifecycle", async () => {
    const { db, records } = buildAuditMockDb({ isPlatformAdmin: true });
    const app = createApp(db);

    await request(app)
      .patch(`/api/v1/platform/gyms/${ORG_ID}`)
      .auth(token, { type: "bearer" })
      .send({ status: "SUSPENDED" })
      .expect(200);

    expect(records[0]).toMatchObject({
      scope: "PLATFORM",
      organizationId: ORG_ID,
      action: "GYM_SUSPENDED",
      previousValue: { status: "ACTIVE" },
      newValue: { status: "SUSPENDED" },
      outcome: "SUCCESS",
      severity: "WARNING",
    });
  });
});
