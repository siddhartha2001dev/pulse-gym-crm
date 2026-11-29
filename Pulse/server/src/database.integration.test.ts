import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { PrismaClient } from "./generated/prisma/client.js";
import type * as GymEmailModule from "./modules/Gym_module/email.js";
import { hashPassword } from "./modules/User_module/auth/service.js";

vi.mock("./modules/Gym_module/email.js", async (importOriginal) => {
  const actual = await importOriginal<typeof GymEmailModule>();
  return {
    ...actual,
    sendGymInvitationEmail: async () => "not_configured" as const,
    sendWorkspaceInvitationEmail: async () => "not_configured" as const,
  };
});

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

const database = testDatabaseUrl
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: testDatabaseUrl }) })
  : null;
const databaseApp = createApp(database ?? null);
const databaseDescribe = testDatabaseUrl ? describe : describe.skip;

databaseDescribe("PostgreSQL integration", () => {
  it("reports a healthy database through the API", async () => {
    const response = await request(databaseApp).get("/api/v1/health");

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      status: "ok",
      service: "pulse-api",
      database: "ok",
    });
  });

  it("can read the deterministic seed organization", async () => {
    if (!database) {
      throw new Error("TEST_DATABASE_URL is set but Prisma is not configured");
    }

    const organization = await database.organization.findUnique({
      where: { id: "00000000-0000-4000-8000-000000000001" },
    });

    expect(organization).toMatchObject({
      id: "00000000-0000-4000-8000-000000000001",
      name: "PULSE Demo Gym",
    });
  });

  it("keeps the invite retryable after a session failure and signs the Super Admin into the registered gym", async () => {
    if (!database) throw new Error("Missing test database");
    const suffix = randomUUID();
    const email = `gym-${suffix}@example.test`;
    const password = "test-only-password";
    const master = await database.user.create({
      data: {
        email: `master-${suffix}@example.test`,
        firstName: "Test",
        lastName: "Master",
        passwordHash: await hashPassword(password),
        platformGrants: { create: { role: "PLATFORM_ADMIN" } },
      },
    });
    let organizationId: string | undefined;

    try {
      const masterLogin = await request(databaseApp)
        .post("/api/v1/auth/login")
        .send({ email: master.email, password, portal: "platform" })
        .expect(200);
      const created = await request(databaseApp)
        .post("/api/v1/platform/gyms")
        .auth(masterLogin.body.data.accessToken, { type: "bearer" })
        .send({
          gymName: `Test Gym ${suffix}`,
          adminEmail: email,
          adminFirstName: "Test",
          adminLastName: "Admin",
        })
        .expect(201);
      organizationId = created.body.data.id;
      const inviteUrl = new URL(created.body.data.invitation.inviteUrl);
      const credentials = { token: inviteUrl.searchParams.get("invite"), password };
      expect(inviteUrl.pathname).toBe(`/gym/${created.body.data.slug}/login`);
      expect(credentials.token).toBeTruthy();

      const failingDatabase = database.$extends({
        query: {
          refreshSession: {
            create: async () => {
              throw new Error("Simulated session write failure");
            },
          },
        },
      });
      await request(createApp(failingDatabase as unknown as PrismaClient))
        .post("/api/v1/gym-invitations/accept")
        .send(credentials)
        .expect(500);
      expect(
        await database.gymProvisioningInvitation.findUnique({
          where: { id: created.body.data.invitation.id },
        }),
      ).toMatchObject({ status: "PENDING" });
      expect(await database.user.findUnique({ where: { email } })).toBeNull();

      const gymBrowser = request.agent(databaseApp);
      const activated = await gymBrowser
        .post("/api/v1/gym-invitations/accept")
        .send(credentials)
        .expect(200);
      expect(activated.body.data.contexts).toMatchObject([
        {
          organizationId,
          organizationSlug: created.body.data.slug,
          role: "GYM_ADMIN",
        },
      ]);
      await request(databaseApp)
        .post("/api/v1/gym-invitations/accept")
        .send(credentials)
        .expect(409)
        .expect(({ body }) => expect(body.error.code).toBe("INVITATION_ACCEPTED"));
      const refreshes = await Promise.all([
        gymBrowser.post("/api/v1/auth/refresh").expect(200),
        gymBrowser.post("/api/v1/auth/refresh").expect(200),
      ]);
      const token = refreshes[0]!.body.data.accessToken;
      await gymBrowser
        .get(`/api/v1/tenants/${organizationId}/access-check`)
        .auth(token, { type: "bearer" })
        .expect(200);
      await gymBrowser.get("/api/v1/platform/gyms").auth(token, { type: "bearer" }).expect(403);
      await gymBrowser.post("/api/v1/auth/logout").expect(204);
      await gymBrowser.get("/api/v1/auth/me").auth(token, { type: "bearer" }).expect(401);
      await gymBrowser.post("/api/v1/auth/refresh").expect(401);

      await gymBrowser
        .post("/api/v1/auth/login")
        .send({ email, password, portal: "platform" })
        .expect(403);
      await gymBrowser
        .post("/api/v1/auth/login")
        .send({ email, password, portal: "gym", gymAddress: "other-gym" })
        .expect(403);
      await gymBrowser
        .post("/api/v1/auth/login")
        .send({ email, password, portal: "gym", gymAddress: created.body.data.slug })
        .expect(200);
      await gymBrowser.post("/api/v1/auth/refresh").expect(200);
    } finally {
      if (organizationId) {
        await database.auditLog.deleteMany({ where: { organizationId } });
        await database.gymProvisioningInvitation.deleteMany({ where: { organizationId } });
        await database.membership.deleteMany({ where: { organizationId } });
        await database.organization.delete({ where: { id: organizationId } });
      }
      await database.auditLog.deleteMany({ where: { actorUserId: master.id } });
      await database.gymProvisioningInvitation.deleteMany({
        where: { invitedByUserId: master.id },
      });
      await database.user.deleteMany({ where: { email: { in: [master.email, email] } } });
    }
  }, 15_000);

  it("registers a gym account and returns a working session in the same request", async () => {
    if (!database) throw new Error("Missing test database");
    const agent = request.agent(databaseApp);
    const email = `register-${randomUUID()}@example.test`;
    const input = {
      email,
      password: "test-only-password",
      firstName: "New",
      lastName: "Admin",
      organizationName: email,
    };
    try {
      await agent
        .post("/api/v1/auth/register")
        .send({ ...input, password: "short" })
        .expect(400);
      const response = await agent.post("/api/v1/auth/register").send(input).expect(201);
      expect(response.body.data.contexts).toMatchObject([
        { organizationName: email, role: "GYM_ADMIN" },
      ]);
      await agent.post("/api/v1/auth/refresh").expect(200);
      await request(databaseApp).post("/api/v1/auth/register").send(input).expect(409);
    } finally {
      await database.auditLog.deleteMany({
        where: { OR: [{ organization: { name: email } }, { actor: { email } }] },
      });
      await database.membership.deleteMany({ where: { user: { email } } });
      await database.organization.deleteMany({ where: { name: email } });
      await database.user.deleteMany({ where: { email } });
    }
  });

  it("keeps member and trainer access tenant-scoped through invite acceptance", async () => {
    if (!database) throw new Error("Missing test database");
    const suffix = randomUUID();
    const adminEmail = `people-admin-${suffix}@example.test`;
    const memberEmail = `member-${suffix}@example.test`;
    const trainerEmail = `trainer-${suffix}@example.test`;
    const password = "test-only-password";
    const organization = await database.organization.create({
      data: { name: `People Gym ${suffix}`, slug: `people-${suffix}` },
    });
    const admin = await database.user.create({
      data: {
        email: adminEmail,
        firstName: "People",
        lastName: "Admin",
        passwordHash: await hashPassword(password),
      },
    });
    await database.membership.create({
      data: { organizationId: organization.id, userId: admin.id, role: "GYM_ADMIN" },
    });

    try {
      const adminLogin = await request(databaseApp)
        .post("/api/v1/auth/login")
        .send({ email: adminEmail, password, portal: "gym", gymAddress: organization.slug })
        .expect(200);
      const token = adminLogin.body.data.accessToken;
      const member = await request(databaseApp)
        .post(`/api/v1/organizations/${organization.id}/members`)
        .auth(token, { type: "bearer" })
        .send({
          firstName: "Member",
          lastName: "One",
          email: memberEmail,
          sendInvite: true,
        })
        .expect(201);
      expect(member.body.data.member.memberCode).toMatch(/^PULSE-/);
      const memberInvite = new URL(member.body.data.invitation.inviteUrl);

      const trainer = await request(databaseApp)
        .post(`/api/v1/organizations/${organization.id}/trainers`)
        .auth(token, { type: "bearer" })
        .send({
          firstName: "Trainer",
          lastName: "One",
          email: trainerEmail,
          specialties: "Strength",
        })
        .expect(201);
      const trainerInvite = new URL(trainer.body.data.invitation.inviteUrl);
      expect(
        (
          await request(databaseApp)
            .get(`/api/v1/organizations/${organization.id}/members`)
            .auth(token, { type: "bearer" })
            .expect(200)
        ).body.data,
      ).toHaveLength(1);

      const memberActivated = await request(databaseApp)
        .post("/api/v1/gym-invitations/accept")
        .send({ token: memberInvite.searchParams.get("token"), password })
        .expect(200);
      expect(memberActivated.body.data.contexts).toMatchObject([
        { organizationId: organization.id, role: "MEMBER" },
      ]);
      const trainerActivated = await request(databaseApp)
        .post("/api/v1/gym-invitations/accept")
        .send({ token: trainerInvite.searchParams.get("token"), password })
        .expect(200);
      expect(trainerActivated.body.data.contexts).toMatchObject([
        { organizationId: organization.id, role: "TRAINER" },
      ]);
      await request(databaseApp)
        .get(`/api/v1/organizations/${organization.id}/members`)
        .auth(trainerActivated.body.data.accessToken, { type: "bearer" })
        .expect(403);
      await request(databaseApp)
        .post("/api/v1/auth/login")
        .send({ email: memberEmail, password, portal: "gym", gymAddress: organization.slug })
        .expect(200);
      await request(databaseApp)
        .post("/api/v1/auth/login")
        .send({ email: trainerEmail, password, portal: "gym", gymAddress: organization.slug })
        .expect(200);
      const trainers = await request(databaseApp)
        .get(`/api/v1/organizations/${organization.id}/trainers`)
        .auth(token, { type: "bearer" })
        .expect(200);
      expect(trainers.body.data).toMatchObject([
        { email: trainerEmail, status: "ACTIVE", specialties: "Strength" },
      ]);
    } finally {
      await database.auditLog.deleteMany({ where: { organizationId: organization.id } });
      await database.workspaceInvitation.deleteMany({ where: { organizationId: organization.id } });
      await database.trainerProfile.deleteMany({ where: { organizationId: organization.id } });
      await database.gymMember.deleteMany({ where: { organizationId: organization.id } });
      await database.activity.deleteMany({ where: { organizationId: organization.id } });
      await database.membership.deleteMany({ where: { organizationId: organization.id } });
      await database.organization.delete({ where: { id: organization.id } });
      await database.user.deleteMany({
        where: { email: { in: [adminEmail, memberEmail, trainerEmail] } },
      });
    }
  }, 15_000);
});

afterAll(async () => {
  await database?.$disconnect();
});
