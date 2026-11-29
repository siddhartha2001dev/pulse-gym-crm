import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { Prisma, type PrismaClient } from "./generated/prisma/client.js";
import { createApp } from "./app.js";
import { createAccessToken } from "./modules/User_module/auth/service.js";
import type * as GymEmailModule from "./modules/Gym_module/email.js";

vi.mock("./modules/Gym_module/email.js", async (importOriginal) => {
  const actual = await importOriginal<typeof GymEmailModule>();
  return {
    ...actual,
    sendGymInvitationEmail: async () => "not_configured" as const,
    sendWorkspaceInvitationEmail: async () => "not_configured" as const,
  };
});

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ORG_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "33333333-3333-4333-8333-333333333333";
const MEMBERSHIP_ID = "44444444-4444-4444-8444-444444444444";
const SESSION_ID = "55555555-5555-4555-8555-555555555555";
const MEMBER_ID = "66666666-6666-4666-8666-666666666666";
const INVITATION_ID = "77777777-7777-4777-8777-777777777777";

function buildMockPrisma(options?: {
  role?: "GYM_ADMIN" | "TRAINER" | "MEMBER";
  isPlatformAdmin?: boolean;
  onListGyms?: () => Promise<unknown>;
}) {
  const role = options?.role ?? "GYM_ADMIN";
  const isPlatformAdmin = options?.isPlatformAdmin ?? false;
  const now = new Date("2026-11-29T12:00:00.000Z");

  const txClient = {
    organization: {
      create: async ({ data }: { data: { name: string; slug: string } }) => ({
        id: ORG_ID,
        name: data.name,
        slug: data.slug,
        status: "PROVISIONING",
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      }),
    },
    gymProvisioningInvitation: {
      create: async ({
        data,
      }: {
        data: { email: string; firstName: string; lastName: string; expiresAt: Date };
      }) => ({
        id: INVITATION_ID,
        organizationId: ORG_ID,
        invitedByUserId: USER_ID,
        email: data.email,
        firstName: data.firstName,
        lastName: data.lastName,
        role: "GYM_ADMIN",
        tokenHash: "hash",
        status: "PENDING",
        expiresAt: data.expiresAt,
        acceptedAt: null,
        revokedAt: null,
        createdAt: now,
      }),
    },
    gymMember: {
      create: async ({
        data,
      }: {
        data: {
          memberCode: string;
          firstName: string;
          lastName: string;
          email?: string;
          phone?: string;
          joinedOn: Date;
        };
      }) => ({
        id: MEMBER_ID,
        organizationId: ORG_ID,
        userId: null,
        memberCode: data.memberCode,
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email ?? null,
        phone: data.phone ?? null,
        joinedOn: data.joinedOn,
        status: "ACTIVE",
        notes: null,
        createdAt: now,
        updatedAt: now,
        invitations: [],
      }),
    },
    workspaceInvitation: {
      updateMany: async () => ({ count: 0 }),
      create: async ({
        data,
      }: {
        data: { email: string; firstName?: string; lastName?: string; expiresAt: Date };
      }) => ({
        id: INVITATION_ID,
        organizationId: ORG_ID,
        invitedById: MEMBERSHIP_ID,
        email: data.email,
        firstName: data.firstName ?? null,
        lastName: data.lastName ?? null,
        memberId: null,
        specialties: null,
        bio: null,
        role: "TRAINER",
        tokenHash: "hash",
        status: "PENDING",
        expiresAt: data.expiresAt,
        acceptedAt: null,
        revokedAt: null,
        createdAt: now,
      }),
    },
    activity: {
      create: async () => ({ id: "activity-1" }),
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: "audit-1", ...data }),
    },
  };

  const client = {
    refreshSession: {
      findFirst: async () => ({ id: SESSION_ID }),
    },
    user: {
      findUnique: async () => ({
        id: USER_ID,
        email: "actor@pulse.local",
        firstName: "Actor",
        lastName: "User",
        isActive: true,
        memberships: isPlatformAdmin
          ? []
          : [
              {
                id: MEMBERSHIP_ID,
                organizationId: ORG_ID,
                role,
                status: "ACTIVE",
                organization: {
                  id: ORG_ID,
                  name: "Pulse Test Gym",
                  slug: "pulse-test-gym",
                  status: "ACTIVE",
                },
              },
            ],
        platformGrants: isPlatformAdmin ? [{ role: "PLATFORM_ADMIN" }] : [],
      }),
    },
    organization: {
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) => {
        if (where.slug) return null;
        if (where.id === ORG_ID) {
          return { id: ORG_ID, name: "Pulse Test Gym", slug: "pulse-test-gym", status: "ACTIVE" };
        }
        return null;
      },
      findMany: async () => {
        if (options?.onListGyms) return options.onListGyms();
        return [
          {
            id: ORG_ID,
            name: "Pulse Test Gym",
            slug: "pulse-test-gym",
            status: "ACTIVE",
            createdAt: now,
            updatedAt: now,
            gymInvitations: [],
          },
        ];
      },
    },
    membership: {
      findFirst: async () =>
        role === "GYM_ADMIN"
          ? {
              id: MEMBERSHIP_ID,
              organizationId: ORG_ID,
              userId: USER_ID,
              role: "GYM_ADMIN",
              status: "ACTIVE",
            }
          : null,
    },
    gymMember: {
      findFirst: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.email) return null;
        if (where.id === MEMBER_ID) {
          return {
            id: MEMBER_ID,
            memberCode: "PULSE-1234ABCD",
            firstName: "Maya",
            lastName: "Lin",
            email: null,
            phone: null,
            joinedOn: now,
            status: "ACTIVE",
            invitations: [],
          };
        }
        return null;
      },
      findMany: async () => [],
    },
    workspaceInvitation: {
      findFirst: async () => null,
      findMany: async () => [],
    },
    $transaction: async <T>(fn: (tx: typeof txClient) => Promise<T>) => fn(txClient),
  };

  return client as unknown as PrismaClient;
}

describe("unconfigured database handling", () => {
  const app = createApp(null);

  it("clears cookie and returns 204 once on logout without a database", async () => {
    const response = await request(app).post("/api/v1/auth/logout");
    expect(response.status).toBe(204);
    expect(response.text).toBe("");
    expect(response.headers["set-cookie"]?.[0]).toContain("pulse_refresh=;");
  });

  it("returns scoped 503 errors on member, trainer, and platform routes", async () => {
    const membersResponse = await request(app).get(`/api/v1/organizations/${ORG_ID}/members`);
    expect(membersResponse.status).toBe(503);
    expect(membersResponse.body.error.code).toBe("DATABASE_UNAVAILABLE");
    expect(membersResponse.body.error.message).toContain("Member management");

    const trainersResponse = await request(app).get(`/api/v1/organizations/${ORG_ID}/trainers`);
    expect(trainersResponse.status).toBe(503);
    expect(trainersResponse.body.error.code).toBe("DATABASE_UNAVAILABLE");
    expect(trainersResponse.body.error.message).toContain("Trainer management");

    const gymsResponse = await request(app).get("/api/v1/platform/gyms");
    expect(gymsResponse.status).toBe(503);
    expect(gymsResponse.body.error.code).toBe("DATABASE_UNAVAILABLE");
  });
});

describe("centralized error handling", () => {
  const token = createAccessToken(USER_ID, SESSION_ID);

  it("rejects malformed JSON bodies cleanly", async () => {
    const app = createApp(buildMockPrisma({ isPlatformAdmin: true }));
    const response = await request(app)
      .post("/api/v1/auth/login")
      .set("Content-Type", "application/json")
      .send("{invalid-json");

    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({
      code: "INVALID_INPUT",
      message: "The request body is invalid.",
    });
  });

  it("maps known Prisma errors and hides internal details on unexpected errors", async () => {
    const conflictApp = createApp(
      buildMockPrisma({
        isPlatformAdmin: true,
        onListGyms: async () => {
          throw new Prisma.PrismaClientKnownRequestError("Unique constraint", {
            code: "P2002",
            clientVersion: "7.0.0",
          });
        },
      }),
    );
    const conflictRes = await request(conflictApp)
      .get("/api/v1/platform/gyms")
      .auth(token, { type: "bearer" });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe("CONFLICT");

    const crashApp = createApp(
      buildMockPrisma({
        isPlatformAdmin: true,
        onListGyms: async () => {
          throw new Error("postgresql://secret:password@db.internal:5432/prod");
        },
      }),
    );
    const crashRes = await request(crashApp)
      .get("/api/v1/platform/gyms")
      .auth(token, { type: "bearer" });
    expect(crashRes.status).toBe(500);
    expect(crashRes.body.error).toEqual({
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred.",
    });
    expect(JSON.stringify(crashRes.body)).not.toContain("postgresql://");
  });
});

describe("RBAC, tenant isolation, validation, and controller flows", () => {
  const token = createAccessToken(USER_ID, SESSION_ID);

  it("rejects unauthenticated requests on protected routes", async () => {
    const app = createApp(buildMockPrisma());

    await request(app).get("/api/v1/platform/gyms").expect(401);
    await request(app).get(`/api/v1/organizations/${ORG_ID}/members`).expect(401);
    await request(app).get(`/api/v1/organizations/${ORG_ID}/trainers`).expect(401);
  });

  it("preserves platform admin, trainer, and tenant isolation checks", async () => {
    const gymAdminApp = createApp(buildMockPrisma({ role: "GYM_ADMIN" }));
    const platformDenied = await request(gymAdminApp)
      .get("/api/v1/platform/gyms")
      .auth(token, { type: "bearer" });
    expect(platformDenied.status).toBe(403);
    expect(platformDenied.body.error.code).toBe("PLATFORM_ACCESS_REQUIRED");

    const crossTenant = await request(gymAdminApp)
      .get(`/api/v1/organizations/${OTHER_ORG_ID}/members`)
      .auth(token, { type: "bearer" });
    expect(crossTenant.status).toBe(404);
    expect(crossTenant.body.error.code).toBe("NOT_FOUND");

    const trainerApp = createApp(buildMockPrisma({ role: "TRAINER" }));
    const trainerDeniedMembers = await request(trainerApp)
      .get(`/api/v1/organizations/${ORG_ID}/members`)
      .auth(token, { type: "bearer" });
    expect(trainerDeniedMembers.status).toBe(403);
    expect(trainerDeniedMembers.body.error.code).toBe("FORBIDDEN");
  });

  it("validates route parameters and request payloads before controllers execute", async () => {
    const platformApp = createApp(buildMockPrisma({ isPlatformAdmin: true }));
    const badGymId = await request(platformApp)
      .patch("/api/v1/platform/gyms/not-a-uuid")
      .auth(token, { type: "bearer" })
      .send({ gymName: "Updated" });
    expect(badGymId.status).toBe(400);
    expect(badGymId.body.error.code).toBe("INVALID_GYM_ID");

    const gymApp = createApp(buildMockPrisma({ role: "GYM_ADMIN" }));
    const badMemberInvite = await request(gymApp)
      .post(`/api/v1/organizations/${ORG_ID}/members`)
      .auth(token, { type: "bearer" })
      .send({ firstName: "Maya", lastName: "Lin", sendInvite: true });
    expect(badMemberInvite.status).toBe(400);
    expect(badMemberInvite.body.error.code).toBe("INVITE_EMAIL_REQUIRED");

    const badTrainerEmail = await request(gymApp)
      .post(`/api/v1/organizations/${ORG_ID}/trainers`)
      .auth(token, { type: "bearer" })
      .send({ firstName: "Sam", lastName: "Coach", email: "invalid-email" });
    expect(badTrainerEmail.status).toBe(400);
    expect(badTrainerEmail.body.error.code).toBe("INVALID_EMAIL");
  });

  it("executes refactored platform gym, member, trainer, and auth controllers end-to-end", async () => {
    const platformApp = createApp(buildMockPrisma({ isPlatformAdmin: true }));
    const gymsList = await request(platformApp)
      .get("/api/v1/platform/gyms")
      .auth(token, { type: "bearer" })
      .expect(200);
    expect(gymsList.body.data).toHaveLength(1);

    const createdGym = await request(platformApp)
      .post("/api/v1/platform/gyms")
      .auth(token, { type: "bearer" })
      .send({
        gymName: "Iron Works",
        adminEmail: "owner@ironworks.test",
        adminFirstName: "Alex",
        adminLastName: "Stone",
      })
      .expect(201);
    expect(createdGym.body.data.name).toBe("Iron Works");
    expect(createdGym.body.data.invitation.email).toBe("owner@ironworks.test");

    const gymApp = createApp(buildMockPrisma({ role: "GYM_ADMIN" }));
    const me = await request(gymApp)
      .get("/api/v1/auth/me")
      .auth(token, { type: "bearer" })
      .expect(200);
    expect(me.body.data.user.email).toBe("actor@pulse.local");

    const createdMember = await request(gymApp)
      .post(`/api/v1/organizations/${ORG_ID}/members`)
      .auth(token, { type: "bearer" })
      .send({ firstName: "Maya", lastName: "Lin" })
      .expect(201);
    expect(createdMember.body.data.member.firstName).toBe("Maya");

    const invitedTrainer = await request(gymApp)
      .post(`/api/v1/organizations/${ORG_ID}/trainers`)
      .auth(token, { type: "bearer" })
      .send({
        firstName: "Sam",
        lastName: "Coach",
        email: "sam@pulse.local",
        specialties: "Strength",
      })
      .expect(201);
    expect(invitedTrainer.body.data.trainer.status).toBe("PENDING_INVITE");
    expect(invitedTrainer.body.data.invitation.email).toBe("sam@pulse.local");
  });
});
