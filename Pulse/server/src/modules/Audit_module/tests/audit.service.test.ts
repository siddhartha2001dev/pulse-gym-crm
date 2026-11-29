import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import { AUDIT_ACTIONS, AUDIT_RESOURCE_TYPES } from "../constants.js";
import { pickAllowedAuditFields, sanitizeAuditPayload } from "../sanitize.js";
import { recordAuditEvent, recordBestEffortSecurityAudit } from "../service.js";
import { provisionGym } from "../../Gym_module/service.js";

describe("Audit sanitization", () => {
  it("strips sensitive keys recursively and redacts bearer/postgres strings", () => {
    const sanitized = sanitizeAuditPayload({
      status: "ACTIVE",
      password: "secret-password",
      passwordHash: "$2b$12$abc",
      nested: {
        accessToken: "jwt-123",
        refreshToken: "refresh-123",
        apiKey: "xkeysib-123",
        medicalNotes: "private",
        authHeader: "Bearer eyJhbGciOiJIUzI1NiJ9.a.b",
        dbUrl: "postgresql://user:pass@host/db",
        safeField: "visible",
      },
    }) as Record<string, unknown>;

    expect(sanitized.status).toBe("ACTIVE");
    expect(sanitized.password).toBeUndefined();
    expect(sanitized.passwordHash).toBeUndefined();

    const nested = sanitized.nested as Record<string, unknown>;
    expect(nested.accessToken).toBeUndefined();
    expect(nested.refreshToken).toBeUndefined();
    expect(nested.apiKey).toBeUndefined();
    expect(nested.medicalNotes).toBeUndefined();
    expect(nested.authHeader).toBe("[REDACTED]");
    expect(nested.dbUrl).toBe("[REDACTED]");
    expect(nested.safeField).toBe("visible");
  });

  it("picks only allowlisted fields and truncates oversized payloads", () => {
    const picked = pickAllowedAuditFields(
      { name: "Iron Gym", passwordHash: "hash", status: "ACTIVE", extra: "ignored" },
      ["name", "status"],
    );
    expect(picked).toEqual({ name: "Iron Gym", status: "ACTIVE" });

    const oversized = sanitizeAuditPayload(
      { entries: Array.from({ length: 40 }, (_, i) => `item-${i}-${"x".repeat(300)}`) },
      1024,
    );
    expect(oversized).toEqual({
      truncated: true,
      note: "Audit payload exceeded maximum safe size.",
    });
  });
});

describe("Audit service validation and transactions", () => {
  it("requires organizationId for TENANT scope and rejects unsupported actions", async () => {
    const db = {
      auditLog: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
      },
    } as unknown as PrismaClient;

    await expect(
      recordAuditEvent(db, {
        scope: "TENANT",
        action: AUDIT_ACTIONS.MEMBER_CREATED,
        resourceType: AUDIT_RESOURCE_TYPES.GYM_MEMBER,
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_AUDIT_EVENT" });

    await expect(
      recordAuditEvent(db, {
        scope: "PLATFORM",
        action: "UNKNOWN_ACTION" as never,
        resourceType: AUDIT_RESOURCE_TYPES.GYM,
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_AUDIT_EVENT" });
  });

  it("persists sanitized platform events and isolates best-effort security logging errors", async () => {
    const createMock = vi.fn(async ({ data }: { data: Record<string, unknown> }) => data);
    const db = { auditLog: { create: createMock } } as unknown as PrismaClient;

    await recordAuditEvent(db, {
      scope: "PLATFORM",
      organizationId: "11111111-1111-4111-8111-111111111111",
      actorUserId: "33333333-3333-4333-8333-333333333333",
      actorRole: "PLATFORM_ADMIN",
      action: AUDIT_ACTIONS.GYM_SUSPENDED,
      resourceType: AUDIT_RESOURCE_TYPES.GYM,
      previousValue: { status: "ACTIVE", token: "should-not-persist" },
      newValue: { status: "SUSPENDED" },
    });

    expect(createMock).toHaveBeenCalledTimes(1);
    const persisted = createMock.mock.calls[0]![0]!.data as Record<string, unknown>;
    expect(persisted.previousValue).toEqual({ status: "ACTIVE" });
    expect(persisted.newValue).toEqual({ status: "SUSPENDED" });
    expect(persisted.severity).toBe("WARNING");

    // Best-effort security logger swallows DB failures without throwing
    const failingDb = {
      auditLog: {
        create: async () => {
          throw new Error("DB down");
        },
      },
    } as unknown as PrismaClient;
    await expect(
      recordBestEffortSecurityAudit(failingDb, {
        scope: "PLATFORM",
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        resourceType: AUDIT_RESOURCE_TYPES.SESSION,
        outcome: "FAILURE",
      }),
    ).resolves.toBeUndefined();
  });

  it("rolls back critical business mutations when mandatory audit persistence fails", async () => {
    let committed = false;
    const mockDb = {
      organization: {
        findUnique: async () => null,
      },
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
        const tx = {
          organization: {
            create: async () => ({
              id: "org-1",
              name: "Rollback Gym",
              slug: "rollback-gym",
              status: "PROVISIONING",
            }),
          },
          gymProvisioningInvitation: {
            create: async () => ({
              id: "inv-1",
              email: "admin@rollback.test",
              firstName: "A",
              lastName: "B",
              expiresAt: new Date(),
            }),
          },
          auditLog: {
            create: async () => {
              throw new Error("Audit table failure");
            },
          },
        };
        const result = await fn(tx);
        committed = true;
        return result;
      },
    } as unknown as PrismaClient;

    await expect(
      provisionGym(
        mockDb,
        {
          gymName: "Rollback Gym",
          adminEmail: "admin@rollback.test",
          adminFirstName: "A",
          adminLastName: "B",
        },
        "33333333-3333-4333-8333-333333333333",
      ),
    ).rejects.toThrow("Audit table failure");

    expect(committed).toBe(false);
  });
});
