import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import type { RedisConfig } from "../../config/redis.config.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { createAccessToken } from "../../modules/User_module/auth/service.js";
import * as redisClientModule from "../../infrastructure/redis/redis.client.js";
import { NON_CACHEABLE_DATASETS } from "./cache.constants.js";
import {
  hashQueryParams,
  platformGymsListKey,
  platformGymsNamespaceKey,
  tenantMembersListKey,
  tenantMembersNamespaceKey,
  tenantTrainersNamespaceKey,
} from "./cache.keys.js";
import { cacheService, createCacheService } from "./cache.service.js";
import type { CacheSetOptions, RedisCommandClient } from "./cache.types.js";

class InMemoryFakeRedis implements RedisCommandClient {
  public isReady = true;
  public readonly store = new Map<string, { value: string; expiresAt: number | null }>();
  public readonly setCalls: Array<{ key: string; options?: CacheSetOptions }> = [];

  get isOpen() {
    return this.isReady;
  }

  private readRaw(key: string): string | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  async get(key: string): Promise<string | null> {
    return this.readRaw(key);
  }

  async set(key: string, value: string, options?: CacheSetOptions): Promise<string | null> {
    this.setCalls.push({ key, options });
    if (options?.NX && this.readRaw(key) !== null) {
      return null;
    }
    const expiresAt =
      options?.PX !== undefined
        ? Date.now() + options.PX
        : options?.EX !== undefined
          ? Date.now() + options.EX * 1000
          : null;
    this.store.set(key, { value, expiresAt });
    return "OK";
  }

  async del(keys: string | string[]): Promise<number> {
    const list = Array.isArray(keys) ? keys : [keys];
    let deleted = 0;
    for (const key of list) {
      if (this.store.delete(key)) deleted += 1;
    }
    return deleted;
  }

  async incr(key: string): Promise<number> {
    const existing = this.store.get(key);
    const active =
      existing && (existing.expiresAt === null || Date.now() <= existing.expiresAt)
        ? existing
        : undefined;
    if (existing && !active) {
      this.store.delete(key);
    }
    const current = Number.parseInt(active?.value ?? "0", 10);
    if (Number.isNaN(current)) {
      throw new Error("ERR value is not an integer or out of range");
    }
    const next = current + 1;
    this.store.set(key, { value: String(next), expiresAt: active?.expiresAt ?? null });
    return next;
  }

  async ping(): Promise<string> {
    return "PONG";
  }

  async eval(_script: string, options: { keys: string[]; arguments: string[] }): Promise<number> {
    const key = options.keys[0];
    const token = options.arguments[0];
    if (key && this.readRaw(key) === token) {
      this.store.delete(key);
      return 1;
    }
    return 0;
  }
}

const ENABLED_CONFIG: RedisConfig = {
  url: "redis://127.0.0.1:6379",
  enabled: true,
  environment: "test",
  defaultTtlSeconds: 60,
  connectTimeoutMs: 500,
  commandTimeoutMs: 250,
  maxRetries: 1,
  maxPayloadBytes: 512 * 1024,
};

const DISABLED_CONFIG: RedisConfig = {
  ...ENABLED_CONFIG,
  enabled: false,
};

const PLATFORM_USER_ID = "33333333-3333-4333-8333-333333333333";
const TENANT_USER_ID = "44444444-4444-4444-8444-444444444444";
const SESSION_ID = "55555555-5555-4555-8555-555555555551";
const GYM_A_ID = "11111111-1111-4111-8111-111111111111";
const GYM_B_ID = "22222222-2222-4222-8222-222222222222";

function buildMockPrismaForCacheRoutes() {
  const gyms = [
    {
      id: GYM_A_ID,
      name: "Pulse Alpha",
      slug: "pulse-alpha",
      status: "ACTIVE" as const,
      createdAt: new Date("2026-11-29T10:00:00.000Z"),
      updatedAt: new Date("2026-11-29T10:00:00.000Z"),
      gymInvitations: [],
    },
  ];
  const membersByOrg: Record<
    string,
    Array<{
      id: string;
      memberCode: string;
      firstName: string;
      lastName: string;
      email: string | null;
      phone: string | null;
      joinedOn: Date;
      status: "ACTIVE" | "INACTIVE";
      invitations: Array<{ status: "PENDING" | "ACCEPTED" | "REVOKED" | "EXPIRED" }>;
    }>
  > = {
    [GYM_A_ID]: [
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
        memberCode: "PULSE-A1",
        firstName: "Asha",
        lastName: "Rao",
        email: "asha@alpha.test",
        phone: null,
        joinedOn: new Date("2026-11-29T00:00:00.000Z"),
        status: "ACTIVE",
        invitations: [],
      },
    ],
    [GYM_B_ID]: [
      {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
        memberCode: "PULSE-B1",
        firstName: "Vikram",
        lastName: "Sen",
        email: "vikram@beta.test",
        phone: null,
        joinedOn: new Date("2026-11-29T00:00:00.000Z"),
        status: "ACTIVE",
        invitations: [],
      },
    ],
  };

  let gymQueries = 0;
  let memberQueries = 0;

  const prisma = {
    $queryRaw: async () => [{ "?column?": 1 }],
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma),
    refreshSession: {
      findFirst: async ({ where }: { where: { id: string; userId: string } }) => ({
        id: where.id,
        userId: where.userId,
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
      }),
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === SESSION_ID
          ? {
              id: SESSION_ID,
              userId: TENANT_USER_ID,
              expiresAt: new Date(Date.now() + 60_000),
              revokedAt: null,
            }
          : {
              id: where.id,
              userId: PLATFORM_USER_ID,
              expiresAt: new Date(Date.now() + 60_000),
              revokedAt: null,
            },
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (where.id === PLATFORM_USER_ID) {
          return {
            id: PLATFORM_USER_ID,
            email: "platform@pulse.test",
            firstName: "Master",
            lastName: "Admin",
            isActive: true,
            platformGrants: [{ role: "PLATFORM_ADMIN" }],
            memberships: [],
          };
        }
        return {
          id: TENANT_USER_ID,
          email: "admin@alpha.test",
          firstName: "Gym",
          lastName: "Admin",
          isActive: true,
          platformGrants: [],
          memberships: [
            {
              id: "mmmmmmmm-mmmm-4mmm-8mmm-mmmmmmmmmmm1",
              role: "GYM_ADMIN",
              status: "ACTIVE",
              organizationId: GYM_A_ID,
              organization: {
                id: GYM_A_ID,
                slug: "pulse-alpha",
                name: "Pulse Alpha",
                status: "ACTIVE",
              },
            },
          ],
        };
      },
    },
    organization: {
      findUnique: async ({ where }: { where: { id?: string } }) => ({
        id: where.id ?? GYM_A_ID,
        name: "Pulse Alpha",
        slug: "pulse-alpha",
        status: "ACTIVE",
        archivedAt: null,
        createdAt: new Date("2026-11-29T10:00:00.000Z"),
        updatedAt: new Date("2026-11-29T10:00:00.000Z"),
      }),
      findMany: async () => {
        gymQueries += 1;
        return gyms.map((item) => ({ ...item }));
      },
      update: async ({ where, data }: { where: { id: string }; data: { name?: string } }) => {
        const target = gyms.find((item) => item.id === where.id);
        if (target && data.name) {
          target.name = data.name;
          target.updatedAt = new Date();
        }
        return target;
      },
    },
    membership: {
      findFirst: async () => ({
        id: "mmmmmmmm-mmmm-4mmm-8mmm-mmmmmmmmmmm1",
        organizationId: GYM_A_ID,
        userId: TENANT_USER_ID,
        role: "GYM_ADMIN",
        status: "ACTIVE",
      }),
    },
    gymMember: {
      findMany: async ({ where }: { where: { organizationId: string } }) => {
        memberQueries += 1;
        return [...(membersByOrg[where.organizationId] ?? [])];
      },
      create: async ({
        data,
      }: {
        data: {
          organizationId: string;
          memberCode: string;
          firstName: string;
          lastName: string;
          email?: string;
          phone?: string;
          joinedOn: Date;
        };
      }) => {
        const created = {
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9",
          memberCode: data.memberCode,
          firstName: data.firstName,
          lastName: data.lastName,
          email: data.email ?? null,
          phone: data.phone ?? null,
          joinedOn: data.joinedOn,
          status: "ACTIVE" as const,
          invitations: [],
        };
        membersByOrg[data.organizationId]?.push(created);
        return created;
      },
      findFirst: async ({
        where,
      }: {
        where: { id?: string; organizationId: string; email?: string };
      }) => {
        if (where.email) return null;
        return membersByOrg[where.organizationId]?.find((m) => m.id === where.id) ?? null;
      },
    },
    activity: {
      create: async () => ({ id: "act-1" }),
    },
    auditLog: {
      create: async () => ({ id: "audit-1" }),
    },
  } as unknown as PrismaClient;

  return {
    prisma,
    getCounts: () => ({ gymQueries, memberQueries }),
  };
}

describe("cache keys and policy invariants", () => {
  it("builds deterministic query hashes independent of property order", () => {
    expect(hashQueryParams({ page: 1, limit: 20, status: "ACTIVE" })).toBe(
      hashQueryParams({ status: "ACTIVE", limit: 20, page: 1 }),
    );
    expect(platformGymsListKey("gen-1", {}, "PLATFORM_ADMIN", "production")).not.toBe(
      platformGymsListKey("gen-1", {}, "PLATFORM_ADMIN", "development"),
    );
    expect(platformGymsListKey("gen-1", {}, "PLATFORM_ADMIN", "test")).not.toBe(
      platformGymsListKey("gen-1", {}, "PLATFORM_READONLY", "test"),
    );
  });

  it("isolates tenant namespaces and rejects blank tenant IDs", () => {
    expect(tenantMembersNamespaceKey("org-a")).not.toBe(tenantMembersNamespaceKey("org-b"));
    expect(tenantTrainersNamespaceKey("org-a")).not.toBe(tenantMembersNamespaceKey("org-a"));
    expect(() => tenantMembersListKey("   ", "gen-1")).toThrow(/organizationId/i);
  });

  it("matches Redis INCR semantics for missing keys in InMemoryFakeRedis", async () => {
    const fakeRedis = new InMemoryFakeRedis();
    expect(await fakeRedis.incr("counter:missing")).toBe(1);
    expect(await fakeRedis.incr("counter:missing")).toBe(2);
  });

  it("documents non-cacheable sensitive datasets explicitly", () => {
    expect(NON_CACHEABLE_DATASETS).toContain("passwords");
    expect(NON_CACHEABLE_DATASETS).toContain("rbac_decisions");
    expect(NON_CACHEABLE_DATASETS).toContain("audit_logs");
  });
});

describe("CacheService resilience, invalidation, and stampede protection", () => {
  it("serves misses from loader, caches subsequent reads, and restores ISO Date fields", async () => {
    const fakeRedis = new InMemoryFakeRedis();
    const service = createCacheService({
      getClient: () => fakeRedis,
      getConfig: () => ENABLED_CONFIG,
    });

    let dbCalls = 0;
    const loader = async () => {
      dbCalls += 1;
      return [{ id: "1", createdAt: new Date("2026-11-29T12:00:00.000Z") }];
    };

    const first = await service.getOrLoad({
      key: "test:gyms:1",
      ttlSeconds: 60,
      dateFields: new Set(["createdAt"]),
      validate: (value): value is Array<{ id: string; createdAt: Date }> => Array.isArray(value),
      loader,
    });
    const second = await service.getOrLoad({
      key: "test:gyms:1",
      ttlSeconds: 60,
      dateFields: new Set(["createdAt"]),
      validate: (value): value is Array<{ id: string; createdAt: Date }> => Array.isArray(value),
      loader,
    });

    expect(dbCalls).toBe(1);
    expect(first[0]?.createdAt).toBeInstanceOf(Date);
    expect(second[0]?.createdAt).toBeInstanceOf(Date);
    expect(second[0]?.createdAt.toISOString()).toBe("2026-11-29T12:00:00.000Z");

    const metrics = service.getMetricsSnapshot();
    expect(metrics.misses).toBe(1);
    expect(metrics.hits).toBe(1);
    expect(metrics.hitRatio).toBe(0.5);
  });

  it("falls back cleanly to PostgreSQL when Redis is down or times out", async () => {
    const downService = createCacheService({
      getClient: () => null,
      getConfig: () => ENABLED_CONFIG,
    });

    const fallbackData = await downService.getOrLoad({
      key: "test:down",
      ttlSeconds: 60,
      loader: async () => ["db-ok"],
    });
    expect(fallbackData).toEqual(["db-ok"]);
    expect(downService.getMetricsSnapshot().fallbacks).toBe(1);

    const stallingRedis: RedisCommandClient = {
      isReady: true,
      get: () => new Promise<string | null>(() => {}),
      set: async () => "OK",
      del: async () => 0,
      incr: async () => 2,
      ping: async () => "PONG",
      eval: async () => 1,
    };

    const timeoutService = createCacheService({
      getClient: () => stallingRedis,
      getConfig: () => ({ ...ENABLED_CONFIG, commandTimeoutMs: 25 }),
    });

    const recovered = await timeoutService.getOrLoad({
      key: "test:timeout",
      ttlSeconds: 60,
      loader: async () => ["recovered"],
    });
    expect(recovered).toEqual(["recovered"]);
    expect(timeoutService.getMetricsSnapshot().errors).toBe(1);
    expect(timeoutService.getMetricsSnapshot().fallbacks).toBe(1);
  });

  it("recovers from corrupted JSON values and oversized payloads", async () => {
    const fakeRedis = new InMemoryFakeRedis();
    await fakeRedis.set("test:corrupt", "{bad-json");

    const service = createCacheService({
      getClient: () => fakeRedis,
      getConfig: () => ({ ...ENABLED_CONFIG, maxPayloadBytes: 64 }),
    });

    const clean = await service.getOrLoad({
      key: "test:corrupt",
      ttlSeconds: 30,
      loader: async () => ["fresh"],
    });
    expect(clean).toEqual(["fresh"]);
    expect(service.getMetricsSnapshot().errors).toBe(1);

    const large = await service.getOrLoad({
      key: "test:oversized",
      ttlSeconds: 30,
      loader: async () => ({ big: "x".repeat(200) }),
    });
    expect(large.big).toHaveLength(200);
    expect(await fakeRedis.get("test:oversized")).toBeNull();
    expect(service.getMetricsSnapshot().payloadSkips).toBe(1);
  });

  it("coalesces concurrent cache misses (single-flight) to avoid DB stampedes", async () => {
    const fakeRedis = new InMemoryFakeRedis();
    const service = createCacheService({
      getClient: () => fakeRedis,
      getConfig: () => ENABLED_CONFIG,
    });

    let dbLoads = 0;
    const loader = async () => {
      dbLoads += 1;
      await new Promise((resolve) => setTimeout(resolve, 25));
      return { count: dbLoads };
    };

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        service.getOrLoad({
          key: "test:stampede",
          ttlSeconds: 60,
          loader,
        }),
      ),
    );

    expect(dbLoads).toBe(1);
    expect(results.every((item) => item.count === 1)).toBe(true);
    expect(service.getMetricsSnapshot().coalescedRequests).toBe(9);
  });

  it("waits briefly and reuses cache populated by another worker holding the distributed lock", async () => {
    const fakeRedis = new InMemoryFakeRedis();
    await fakeRedis.set("lock:test:distlock", "other-worker", { NX: true, PX: 1000 });
    setTimeout(() => {
      void fakeRedis.set("test:distlock", JSON.stringify({ fromOtherWorker: true }), { EX: 60 });
    }, 25);

    const service = createCacheService({
      getClient: () => fakeRedis,
      getConfig: () => ENABLED_CONFIG,
    });

    let localDbCalls = 0;
    const loaded = await service.getOrLoad({
      key: "test:distlock",
      ttlSeconds: 60,
      lockWaitMs: 250,
      loader: async () => {
        localDbCalls += 1;
        return { fromOtherWorker: false };
      },
    });

    expect(loaded).toEqual({ fromOtherWorker: true });
    expect(localDbCalls).toBe(0);
    expect(service.getMetricsSnapshot().coalescedRequests).toBe(1);
  });

  it("prevents stale writes if namespace is invalidated mid-flight and passes first invalidation cleanly", async () => {
    const fakeRedis = new InMemoryFakeRedis();
    const service = createCacheService({
      getClient: () => fakeRedis,
      getConfig: () => ENABLED_CONFIG,
    });

    const nsKey = platformGymsNamespaceKey("test");
    let capturedInitialGen: string | null = null;
    let builtKeyDuringStaleRun = "";

    const staleResult = await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (generation) => {
        builtKeyDuringStaleRun = platformGymsListKey(generation, {}, "PLATFORM_ADMIN", "test");
        return builtKeyDuringStaleRun;
      },
      ttlSeconds: 60,
      loader: async () => {
        capturedInitialGen = await fakeRedis.get(nsKey);
        // Mutation commits and invalidates the namespace before old DB query finishes
        await service.invalidateNamespaces([nsKey]);
        return ["stale-snapshot"];
      },
    });

    expect(staleResult).toEqual(["stale-snapshot"]);
    expect(capturedInitialGen).toBeTruthy();
    // Stale read must NOT populate old generation OR new generation
    expect(await fakeRedis.get(builtKeyDuringStaleRun)).toBeNull();
    expect(service.getMetricsSnapshot().staleFillDiscards).toBe(1);

    const activeGenAfterInvalidation = await fakeRedis.get(nsKey);
    expect(activeGenAfterInvalidation).toBeTruthy();
    expect(activeGenAfterInvalidation).not.toBe(capturedInitialGen);

    const freshResult = await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (generation) => platformGymsListKey(generation, {}, "PLATFORM_ADMIN", "test"),
      ttlSeconds: 60,
      loader: async () => ["fresh-snapshot"],
    });
    expect(freshResult).toEqual(["fresh-snapshot"]);
    expect(
      await fakeRedis.get(
        platformGymsListKey(activeGenAfterInvalidation!, {}, "PLATFORM_ADMIN", "test"),
      ),
    ).toBe(JSON.stringify(["fresh-snapshot"]));
  });

  it("opens circuit breaker after repeated command failures and recovers pending invalidations", async () => {
    let failCommands = true;
    const backing = new InMemoryFakeRedis();
    const flakyRedis: RedisCommandClient = {
      get isReady() {
        return true;
      },
      get: async (k) => {
        if (failCommands) throw new Error("ECONNRESET");
        return backing.get(k);
      },
      set: async (k, v, o) => {
        if (failCommands) throw new Error("ECONNRESET");
        return backing.set(k, v, o);
      },
      del: async (k) => backing.del(k),
      incr: async (k) => backing.incr(k),
      ping: async () => "PONG",
      eval: async (s, o) => backing.eval(s, o),
    };

    const service = createCacheService({
      getClient: () => flakyRedis,
      getConfig: () => ENABLED_CONFIG,
      circuitFailureThreshold: 2,
      circuitOpenMs: 5_000,
    });

    // Trigger 2 failures -> opens circuit breaker
    await service.getOrLoad({ key: "cb:1", ttlSeconds: 30, loader: async () => "v1" });
    await service.getOrLoad({ key: "cb:2", ttlSeconds: 30, loader: async () => "v2" });
    expect(service.getMetricsSnapshot().circuitBreaker.state).toBe("OPEN");

    // Subsequent read bypasses immediately while circuit is OPEN without calling Redis
    const errorsBeforeBypass = service.getMetricsSnapshot().errors;
    const bypassed = await service.getOrLoad({
      key: "cb:3",
      ttlSeconds: 30,
      loader: async () => "bypassed",
    });
    expect(bypassed).toBe("bypassed");
    expect(service.getMetricsSnapshot().errors).toBe(errorsBeforeBypass);
    expect(service.getMetricsSnapshot().bypasses).toBeGreaterThanOrEqual(1);

    // Failed invalidation queues pending entry and reconciles upon recovery
    const nsKey = tenantMembersNamespaceKey("org-recovery", "test");
    await service.invalidateNamespaces([nsKey]);
    expect(service.getMetricsSnapshot().pendingInvalidations).toBe(1);

    failCommands = false;
    await service.onRedisRecovered();
    expect(service.getMetricsSnapshot().circuitBreaker.state).toBe("CLOSED");
    expect(service.getMetricsSnapshot().pendingInvalidations).toBe(0);
    expect(await backing.get(nsKey)).toBeTruthy();
  });
});

describe("Platform cache endpoints, RBAC, and post-mutation invalidation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    cacheService.resetMetrics();
  });

  it("enforces authentication and platform admin permissions on /api/v1/platform/cache/metrics", async () => {
    const { prisma } = buildMockPrismaForCacheRoutes();
    const app = createApp(prisma);

    const unauth = await request(app).get("/api/v1/platform/cache/metrics");
    expect(unauth.status).toBe(401);

    const tenantToken = createAccessToken(TENANT_USER_ID, SESSION_ID);
    const forbidden = await request(app)
      .get("/api/v1/platform/cache/metrics")
      .set("Authorization", `Bearer ${tenantToken}`);
    expect(forbidden.status).toBe(403);

    const platformToken = createAccessToken(
      PLATFORM_USER_ID,
      "55555555-5555-4555-8555-555555555552",
    );
    const allowed = await request(app)
      .get("/api/v1/platform/cache/metrics")
      .set("Authorization", `Bearer ${platformToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.metrics).toBeDefined();
    expect(allowed.body.data.health).toBeDefined();
  });

  it("reports Redis readiness on /api/v1/health/ready without breaking /api/v1/health", async () => {
    const { prisma } = buildMockPrismaForCacheRoutes();
    const app = createApp(prisma);

    const ready = await request(app).get("/api/v1/health/ready");
    expect(ready.status).toBe(200);
    expect(ready.body.data.database).toBe("ok");
    expect(ready.body.data.redis.status).toBe("disabled");
  });

  it("caches tenant member lists per organization and invalidates on mutation when cache is enabled", async () => {
    const fakeRedis = new InMemoryFakeRedis();
    vi.spyOn(redisClientModule, "getRedisClient").mockReturnValue(
      fakeRedis as unknown as ReturnType<typeof redisClientModule.getRedisClient>,
    );
    vi.spyOn(redisClientModule, "getRedisConfigSnapshot").mockReturnValue(ENABLED_CONFIG);

    const previousRedisUrl = process.env.REDIS_URL;
    const previousCacheEnabled = process.env.CACHE_ENABLED;
    const previousTestEnable = process.env.REDIS_TEST_ENABLE;
    process.env.REDIS_URL = "redis://127.0.0.1:6379";
    process.env.CACHE_ENABLED = "true";
    process.env.REDIS_TEST_ENABLE = "true";

    try {
      const { prisma, getCounts } = buildMockPrismaForCacheRoutes();
      const app = createApp(prisma);
      const token = createAccessToken(TENANT_USER_ID, SESSION_ID);

      const first = await request(app)
        .get(`/api/v1/organizations/${GYM_A_ID}/members`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", GYM_A_ID)
        .set("X-Tenant-Role", "GYM_ADMIN");
      expect(first.status).toBe(200);
      expect(first.body.data).toHaveLength(1);
      expect(getCounts().memberQueries).toBe(1);

      const second = await request(app)
        .get(`/api/v1/organizations/${GYM_A_ID}/members`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", GYM_A_ID)
        .set("X-Tenant-Role", "GYM_ADMIN");
      expect(second.status).toBe(200);
      expect(second.body.data).toHaveLength(1);
      expect(getCounts().memberQueries).toBe(1);

      const created = await request(app)
        .post(`/api/v1/organizations/${GYM_A_ID}/members`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", GYM_A_ID)
        .set("X-Tenant-Role", "GYM_ADMIN")
        .send({ firstName: "Kabir", lastName: "Mehta", sendInvite: false });
      expect(created.status).toBe(201);

      const afterCreate = await request(app)
        .get(`/api/v1/organizations/${GYM_A_ID}/members`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", GYM_A_ID)
        .set("X-Tenant-Role", "GYM_ADMIN");
      expect(afterCreate.status).toBe(200);
      expect(afterCreate.body.data).toHaveLength(2);
      expect(getCounts().memberQueries).toBe(2);

      // Cross-tenant isolation: tenant A user gets 404 anti-enumeration when requesting tenant B
      const crossTenant = await request(app)
        .get(`/api/v1/organizations/${GYM_B_ID}/members`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", GYM_B_ID)
        .set("X-Tenant-Role", "GYM_ADMIN");
      expect(crossTenant.status).toBe(404);
    } finally {
      process.env.REDIS_URL = previousRedisUrl;
      process.env.CACHE_ENABLED = previousCacheEnabled;
      process.env.REDIS_TEST_ENABLE = previousTestEnable;
      void DISABLED_CONFIG;
    }
  });
});
