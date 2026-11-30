import { describe, expect, it, vi } from "vitest";
import { PLATFORM_ROLE_PERMISSIONS } from "../../../common/security/permissions.js";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import * as gymModule from "../../Gym_module/index.js";
import type { UserContext } from "../../User_module/index.js";
import {
  assertPlatformAdminActor,
  assertPlatformPermission,
  resolvePlatformCapabilities,
  resolvePlatformPermissions,
} from "../policy.js";
import {
  archiveManagedGym,
  getMasterAdminContext,
  listManagedGyms,
  provisionManagedGym,
  resendManagedGymInvitation,
  updateManagedGym,
} from "../service.js";

const PLATFORM_USER_ID = "11111111-1111-4111-8111-111111111111";
const GYM_ADMIN_USER_ID = "22222222-2222-4222-8222-222222222222";
const INACTIVE_USER_ID = "33333333-3333-4333-8333-333333333333";

function buildUserContextDb(options: {
  id: string;
  isActive: boolean;
  isPlatformAdmin: boolean;
  includeSecretField?: boolean;
}) {
  return {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (where.id !== options.id) {
          return null;
        }
        return {
          id: options.id,
          email: "master@pulse.local",
          firstName: "Avery",
          lastName: "Stone",
          isActive: options.isActive,
          ...(options.includeSecretField
            ? { passwordHash: "$argon2id$secret-should-not-leak" }
            : {}),
          memberships: [],
          platformGrants: options.isPlatformAdmin ? [{ role: "PLATFORM_ADMIN" as const }] : [],
        };
      },
    },
  } as unknown as PrismaClient;
}

describe("MasterAdmin_module service & policy", () => {
  it("resolves authenticated PLATFORM_ADMIN context with permissions and capabilities without leaking secrets", async () => {
    const db = buildUserContextDb({
      id: PLATFORM_USER_ID,
      isActive: true,
      isPlatformAdmin: true,
      includeSecretField: true,
    });

    const context = await getMasterAdminContext(db, PLATFORM_USER_ID);

    expect(context).toEqual({
      id: PLATFORM_USER_ID,
      displayName: "Avery Stone",
      firstName: "Avery",
      lastName: "Stone",
      email: "master@pulse.local",
      isActive: true,
      role: "PLATFORM_ADMIN",
      roles: ["PLATFORM_ADMIN"],
      permissions: [...PLATFORM_ROLE_PERMISSIONS.PLATFORM_ADMIN].sort(),
      capabilities: {
        canManageGyms: true,
        canInviteGyms: true,
        canArchiveGyms: true,
        canReadAuditLogs: true,
        canReadCacheMetrics: true,
      },
    });
    expect("passwordHash" in (context as unknown as Record<string, unknown>)).toBe(false);
  });

  it("rejects non-platform user with 403 PLATFORM_ACCESS_REQUIRED", async () => {
    const db = buildUserContextDb({
      id: GYM_ADMIN_USER_ID,
      isActive: true,
      isPlatformAdmin: false,
    });

    await expect(getMasterAdminContext(db, GYM_ADMIN_USER_ID)).rejects.toMatchObject({
      statusCode: 403,
      code: "PLATFORM_ACCESS_REQUIRED",
    });
  });

  it("rejects inactive user with 403 ACCOUNT_INACTIVE", async () => {
    const db = buildUserContextDb({
      id: INACTIVE_USER_ID,
      isActive: false,
      isPlatformAdmin: true,
    });

    await expect(getMasterAdminContext(db, INACTIVE_USER_ID)).rejects.toMatchObject({
      statusCode: 403,
      code: "ACCOUNT_INACTIVE",
    });
  });

  it("rejects unknown user with 403 ACCOUNT_INACTIVE", async () => {
    const db = buildUserContextDb({
      id: PLATFORM_USER_ID,
      isActive: true,
      isPlatformAdmin: true,
    });

    await expect(
      getMasterAdminContext(db, "44444444-4444-4444-8444-444444444444"),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "ACCOUNT_INACTIVE",
    });
  });

  it("derives sorted permissions and capabilities accurately", () => {
    const permissions = resolvePlatformPermissions(["PLATFORM_ADMIN"]);
    expect(permissions).toEqual([...PLATFORM_ROLE_PERMISSIONS.PLATFORM_ADMIN].sort());

    expect(resolvePlatformCapabilities(permissions)).toEqual({
      canManageGyms: true,
      canInviteGyms: true,
      canArchiveGyms: true,
      canReadAuditLogs: true,
      canReadCacheMetrics: true,
    });

    expect(resolvePlatformCapabilities(["platform.gym.read"])).toEqual({
      canManageGyms: false,
      canInviteGyms: false,
      canArchiveGyms: false,
      canReadAuditLogs: false,
      canReadCacheMetrics: false,
    });
  });

  it("enforces actor platform grants before delegating gym operations", async () => {
    const platformActor: UserContext = {
      user: {
        id: PLATFORM_USER_ID,
        email: "master@pulse.local",
        firstName: "Avery",
        lastName: "Stone",
      },
      memberships: [],
      platformRoles: ["PLATFORM_ADMIN"],
      suspendedOrganizationIds: [],
    };
    const nonPlatformActor: UserContext = {
      ...platformActor,
      user: { ...platformActor.user, id: GYM_ADMIN_USER_ID },
      platformRoles: [],
    };

    expect(() => assertPlatformAdminActor(nonPlatformActor)).toThrow();
    expect(() => assertPlatformPermission(nonPlatformActor, "platform.gym.create")).toThrow();

    const db = {} as PrismaClient;
    const listSpy = vi.spyOn(gymModule, "listGyms").mockResolvedValueOnce([]);
    const provisionSpy = vi.spyOn(gymModule, "provisionGym").mockResolvedValueOnce({
      id: "org-1",
      name: "Apex Gym",
      slug: "apex-gym",
      invitation: {
        id: "inv-1",
        email: "owner@apex.local",
        expiresAt: new Date("2026-12-07T00:00:00.000Z"),
        deliveryStatus: "not_configured",
      },
    });
    const updateSpy = vi.spyOn(gymModule, "updateGym").mockResolvedValueOnce({
      id: "org-1",
      name: "Apex Gym Updated",
      slug: "apex-gym",
      status: "ACTIVE",
      createdAt: new Date(),
      updatedAt: new Date(),
      archivedAt: null,
    });
    const archiveSpy = vi.spyOn(gymModule, "archiveGym").mockResolvedValueOnce({
      id: "org-1",
      name: "Apex Gym Updated",
      slug: "apex-gym",
      status: "ARCHIVED",
      createdAt: new Date(),
      updatedAt: new Date(),
      archivedAt: new Date(),
    });
    const resendSpy = vi.spyOn(gymModule, "resendGymInvitation").mockResolvedValueOnce({
      id: "org-1",
      name: "Apex Gym",
      slug: "apex-gym",
      invitation: {
        id: "inv-2",
        email: "owner@apex.local",
        expiresAt: new Date("2026-12-07T00:00:00.000Z"),
        deliveryStatus: "not_configured",
      },
    });

    try {
      await expect(listManagedGyms(db, nonPlatformActor)).rejects.toMatchObject({
        statusCode: 403,
        code: "PLATFORM_ACCESS_REQUIRED",
      });
      await expect(
        provisionManagedGym(db, nonPlatformActor, {
          gymName: "Apex Gym",
          adminFirstName: "Maya",
          adminLastName: "Lin",
          adminEmail: "owner@apex.local",
        }),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: "PLATFORM_ACCESS_REQUIRED",
      });

      await listManagedGyms(db, platformActor);
      expect(listSpy).toHaveBeenCalledWith(db, "PLATFORM_ADMIN");

      const provisionInput = {
        gymName: "Apex Gym",
        adminFirstName: "Maya",
        adminLastName: "Lin",
        adminEmail: "owner@apex.local",
      };
      await provisionManagedGym(db, platformActor, provisionInput);
      expect(provisionSpy).toHaveBeenCalledWith(db, provisionInput, PLATFORM_USER_ID, undefined);

      await updateManagedGym(db, platformActor, "org-1", { gymName: "Apex Gym Updated" });
      expect(updateSpy).toHaveBeenCalledWith(
        db,
        "org-1",
        { gymName: "Apex Gym Updated" },
        undefined,
      );

      await archiveManagedGym(db, platformActor, "org-1");
      expect(archiveSpy).toHaveBeenCalledWith(db, "org-1", undefined);

      await resendManagedGymInvitation(db, platformActor, "org-1");
      expect(resendSpy).toHaveBeenCalledWith(db, "org-1", PLATFORM_USER_ID, undefined);
    } finally {
      listSpy.mockRestore();
      provisionSpy.mockRestore();
      updateSpy.mockRestore();
      archiveSpy.mockRestore();
      resendSpy.mockRestore();
    }
  });
});
