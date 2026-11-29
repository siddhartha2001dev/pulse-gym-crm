import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import {
  findPlatformAuditLogById,
  findPlatformAuditLogs,
  findTenantAuditLogById,
  findTenantAuditLogs,
} from "../repository.js";

describe("Audit repository scoping", () => {
  it("always constrains platform queries to scope=PLATFORM", async () => {
    const findMany = vi.fn(async () => []);
    const findFirst = vi.fn(async () => null);
    const db = { auditLog: { findMany, findFirst } } as unknown as PrismaClient;

    await findPlatformAuditLogs(db, {
      page: 2,
      limit: 25,
      action: "GYM_SUSPENDED",
      sortOrder: "desc",
    });

    expect(findMany).toHaveBeenCalledTimes(1);
    const manyArgs = (
      findMany.mock.calls[0] as unknown as [
        { where: { AND: unknown[] }; skip: number; take: number; orderBy: unknown[] },
      ]
    )[0];
    expect(manyArgs.where.AND).toContainEqual({ scope: "PLATFORM" });
    expect(manyArgs.where.AND).toContainEqual({ action: "GYM_SUSPENDED" });
    expect(manyArgs.skip).toBe(25);
    expect(manyArgs.take).toBe(25);
    expect(manyArgs.orderBy).toEqual([{ createdAt: "desc" }, { id: "desc" }]);

    await findPlatformAuditLogById(db, "audit-123");
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "audit-123", scope: "PLATFORM" },
      }),
    );
  });

  it("always constrains tenant queries to scope=TENANT and organizationId", async () => {
    const findMany = vi.fn(async () => []);
    const findFirst = vi.fn(async () => null);
    const db = { auditLog: { findMany, findFirst } } as unknown as PrismaClient;

    const orgId = "11111111-1111-4111-8111-111111111111";
    await findTenantAuditLogs(db, orgId, {
      page: 1,
      limit: 20,
      sortOrder: "asc",
    });

    const manyArgs = (findMany.mock.calls[0] as unknown as [{ where: { AND: unknown[] } }])[0];
    expect(manyArgs.where.AND).toContainEqual({ scope: "TENANT" });
    expect(manyArgs.where.AND).toContainEqual({ organizationId: orgId });

    await findTenantAuditLogById(db, orgId, "audit-tenant-1");
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "audit-tenant-1", scope: "TENANT", organizationId: orgId },
      }),
    );
  });
});
