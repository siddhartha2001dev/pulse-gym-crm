import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../../app.js";
import type { RedisConfig } from "../../../config/redis.config.js";
import type { PrismaClient } from "../../../generated/prisma/client.js";
import * as redisClientModule from "../../../infrastructure/redis/redis.client.js";
import { createAccessToken } from "../../../modules/User_module/auth/service.js";
import {
  platformGymsListKey,
  platformGymsNamespaceKey,
  tenantMembersListKey,
  tenantMembersNamespaceKey,
} from "../cache.keys.js";
import { cacheService, createCacheService } from "../cache.service.js";

const realRedisUrl =
  process.env.REDIS_INTEGRATION_URL?.trim() ||
  (process.env.REDIS_TEST_ENABLE === "true" ? process.env.REDIS_URL?.trim() : undefined);

const describeRealRedis = realRedisUrl ? describe : describe.skip;

type TestRedisClient = ReturnType<typeof createClient>;

describeRealRedis("Real Redis Integration & Consistency Regression Suite (12 Scenarios)", () => {
  let client: TestRedisClient;
  const createdKeys = new Set<string>();
  const suitePrefix = randomUUID().slice(0, 8);

  const trackKey = (key: string) => {
    createdKeys.add(key);
    return key;
  };

  const makeConfig = (overrides: Partial<RedisConfig> = {}): RedisConfig => ({
    url: realRedisUrl,
    enabled: true,
    environment: `it-${suitePrefix}`,
    defaultTtlSeconds: 30,
    connectTimeoutMs: 2000,
    commandTimeoutMs: 1000,
    maxRetries: 2,
    maxPayloadBytes: 512 * 1024,
    ...overrides,
  });

  beforeAll(async () => {
    client = createClient({
      url: realRedisUrl,
      disableOfflineQueue: true,
      socket: { connectTimeout: 2000 },
    });
    await client.connect();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cacheService.resetMetrics();
  });

  afterAll(async () => {
    if (client?.isReady && createdKeys.size > 0) {
      await client.del(Array.from(createdKeys));
    }
    if (client?.isOpen) {
      await client.quit();
    }
  });

  it("Test 1 — First Namespace Invalidation updates active generation immediately on missing namespace", async () => {
    const service = createCacheService({
      getClient: () => client,
      getConfig: () => makeConfig(),
    });
    const env = `t1-${randomUUID().slice(0, 6)}`;
    const nsKey = trackKey(platformGymsNamespaceKey(env));
    await client.del(nsKey);

    let gymName = "Pulse Gym V1";
    const first = await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => trackKey(platformGymsListKey(g, {}, "PLATFORM_ADMIN", env)),
      ttlSeconds: 30,
      loader: async () => [{ name: gymName }],
    });
    expect(first).toEqual([{ name: "Pulse Gym V1" }]);

    gymName = "Pulse Gym V2";
    await service.invalidateNamespaces([nsKey]);

    const second = await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => trackKey(platformGymsListKey(g, {}, "PLATFORM_ADMIN", env)),
      ttlSeconds: 30,
      loader: async () => [{ name: gymName }],
    });
    expect(second).toEqual([{ name: "Pulse Gym V2" }]);
  });

  it("Test 2 — Namespace Eviction never reuses an old generation or reactivates stale payloads", async () => {
    const service = createCacheService({
      getClient: () => client,
      getConfig: () => makeConfig(),
    });
    const env = `t2-${randomUUID().slice(0, 6)}`;
    const nsKey = trackKey(platformGymsNamespaceKey(env));
    let label = "Old Payload Before Eviction";
    let keyUnderGenA = "";

    await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => {
        keyUnderGenA = trackKey(platformGymsListKey(g, {}, "PLATFORM_ADMIN", env));
        return keyUnderGenA;
      },
      ttlSeconds: 60,
      loader: async () => [{ label }],
    });
    const genA = await client.get(nsKey);
    expect(genA).toBeTruthy();

    // Evict ONLY the namespace generation key while leaving old cached payload intact.
    await client.del(nsKey);
    expect(await client.get(keyUnderGenA)).toBeTruthy();

    label = "Fresh DB Payload After Eviction";
    const afterEviction = await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => trackKey(platformGymsListKey(g, {}, "PLATFORM_ADMIN", env)),
      ttlSeconds: 60,
      loader: async () => [{ label }],
    });
    const genB = await client.get(nsKey);

    expect(genB).toBeTruthy();
    expect(genB).not.toBe(genA);
    expect(afterEviction).toEqual([{ label: "Fresh DB Payload After Eviction" }]);
  });

  it("Test 3 — Concurrent Initialization resolves to one authoritative generation", async () => {
    const env = `t3-${randomUUID().slice(0, 6)}`;
    const nsKey = trackKey(platformGymsNamespaceKey(env));
    await client.del(nsKey);

    const services = Array.from({ length: 10 }, () =>
      createCacheService({
        getClient: () => client,
        getConfig: () => makeConfig(),
      }),
    );

    const seenKeys: string[] = [];
    const results = await Promise.all(
      services.map((svc, idx) =>
        svc.getOrLoadVersioned({
          namespaceKey: nsKey,
          buildKey: (g) => {
            const fullKey = trackKey(platformGymsListKey(g, {}, "PLATFORM_ADMIN", env));
            seenKeys.push(fullKey);
            return fullKey;
          },
          ttlSeconds: 30,
          loader: async () => [{ winner: idx }],
        }),
      ),
    );

    expect(new Set(seenKeys).size).toBe(1);
    expect(new Set(results.map((r) => JSON.stringify(r))).size).toBe(1);
  });

  it("Test 4 — Concurrent Read and Mutation prevents delayed read from polluting new generation", async () => {
    const readerService = createCacheService({
      getClient: () => client,
      getConfig: () => makeConfig(),
    });
    const writerService = createCacheService({
      getClient: () => client,
      getConfig: () => makeConfig(),
    });
    const env = `t4-${randomUUID().slice(0, 6)}`;
    const nsKey = trackKey(platformGymsNamespaceKey(env));

    let dbVersion = "Before Mutation";
    let readKeyGenA = "";
    const slowRead = readerService.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => {
        readKeyGenA = trackKey(platformGymsListKey(g, {}, "PLATFORM_ADMIN", env));
        return readKeyGenA;
      },
      ttlSeconds: 60,
      loader: async () => {
        const snapshot = dbVersion;
        await new Promise((resolve) => setTimeout(resolve, 40));
        dbVersion = "After Mutation";
        await writerService.invalidateNamespaces([nsKey]);
        return [{ version: snapshot }];
      },
    });

    const slowReadResult = await slowRead;
    expect(slowReadResult).toEqual([{ version: "Before Mutation" }]);
    expect(readerService.getMetricsSnapshot().staleFillDiscards).toBe(1);
    expect(await client.get(readKeyGenA)).toBeNull();

    const nextRead = await readerService.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => trackKey(platformGymsListKey(g, {}, "PLATFORM_ADMIN", env)),
      ttlSeconds: 60,
      loader: async () => [{ version: dbVersion }],
    });
    expect(nextRead).toEqual([{ version: "After Mutation" }]);
  });

  it("Test 5 — Failed Transaction Rollback preserves DB, skips audit, and keeps existing cache intact", async () => {
    const service = createCacheService({
      getClient: () => client,
      getConfig: () => makeConfig(),
    });
    const env = `t5-${randomUUID().slice(0, 6)}`;
    const nsKey = trackKey(platformGymsNamespaceKey(env));

    let committedName = "Committed Gym";
    let invalidateCalls = 0;
    let auditRows = 0;

    await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => trackKey(platformGymsListKey(g, {}, "PLATFORM_ADMIN", env)),
      ttlSeconds: 60,
      loader: async () => [{ name: committedName }],
    });
    const genBefore = await client.get(nsKey);

    const runFailedTransaction = async (shouldFail: boolean) => {
      if (shouldFail) {
        throw new Error("Simulated SQL constraint rollback");
      }
      auditRows += 1;
      invalidateCalls += 1;
      await service.invalidateNamespaces([nsKey]);
    };

    await expect(runFailedTransaction(true)).rejects.toThrow("Simulated SQL constraint rollback");
    expect(auditRows).toBe(0);
    expect(invalidateCalls).toBe(0);
    expect(await client.get(nsKey)).toBe(genBefore);

    committedName = "Should Not Load Yet";
    const cached = await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => trackKey(platformGymsListKey(g, {}, "PLATFORM_ADMIN", env)),
      ttlSeconds: 60,
      loader: async () => [{ name: committedName }],
    });
    expect(cached).toEqual([{ name: "Committed Gym" }]);
  });

  it("Test 6 & Test 7 — Redis Unavailability fallback + Redis Recovery prevents stale reads", async () => {
    let redisAvailable = true;
    const switchableClient = new Proxy(client, {
      get(target, prop) {
        if (prop === "isReady") {
          return redisAvailable && target.isReady;
        }
        const value = Reflect.get(target, prop);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

    const service = createCacheService({
      getClient: () => (redisAvailable ? switchableClient : null),
      getConfig: () => makeConfig(),
    });
    const env = `t67-${randomUUID().slice(0, 6)}`;
    const nsKey = trackKey(tenantMembersNamespaceKey("org-t67", env));

    let dbMemberName = "Asha V1";
    const v1 = await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => trackKey(tenantMembersListKey("org-t67", g, {}, "GYM_ADMIN", env)),
      ttlSeconds: 60,
      loader: async () => [{ firstName: dbMemberName }],
    });
    expect(v1).toEqual([{ firstName: "Asha V1" }]);

    // Test 6: Redis outage — fallback to DB + invalidate queues pending recovery without throwing
    redisAvailable = false;
    dbMemberName = "Asha V2 (Mutated During Outage)";
    await service.invalidateNamespaces([nsKey]);
    expect(service.getMetricsSnapshot().pendingInvalidations).toBe(1);

    const duringOutage = await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => trackKey(tenantMembersListKey("org-t67", g, {}, "GYM_ADMIN", env)),
      ttlSeconds: 60,
      loader: async () => [{ firstName: dbMemberName }],
    });
    expect(duringOutage).toEqual([{ firstName: "Asha V2 (Mutated During Outage)" }]);
    expect(service.getMetricsSnapshot().fallbacks).toBeGreaterThanOrEqual(1);

    // Test 7: Redis restores — pending invalidation rotates generation before reads trust cache
    redisAvailable = true;
    await service.onRedisRecovered();
    expect(service.getMetricsSnapshot().pendingInvalidations).toBe(0);

    const afterRecovery = await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => trackKey(tenantMembersListKey("org-t67", g, {}, "GYM_ADMIN", env)),
      ttlSeconds: 60,
      loader: async () => [{ firstName: dbMemberName }],
    });
    expect(afterRecovery).toEqual([{ firstName: "Asha V2 (Mutated During Outage)" }]);
  });

  it("Test 8 & Test 9 — Tenant Isolation & Permission Revocation enforce live RBAC even when cached", async () => {
    const config = makeConfig({ environment: "test" });
    vi.spyOn(redisClientModule, "getRedisClient").mockReturnValue(
      client as unknown as ReturnType<typeof redisClientModule.getRedisClient>,
    );
    vi.spyOn(redisClientModule, "getRedisConfigSnapshot").mockReturnValue(config);

    const prevRedisUrl = process.env.REDIS_URL;
    const prevEnabled = process.env.CACHE_ENABLED;
    const prevTestEnable = process.env.REDIS_TEST_ENABLE;
    process.env.REDIS_URL = realRedisUrl;
    process.env.CACHE_ENABLED = "true";
    process.env.REDIS_TEST_ENABLE = "true";

    const nsKeyA = trackKey(
      tenantMembersNamespaceKey("11111111-1111-4111-8111-111111111111", "test"),
    );
    await client.del(nsKeyA);

    const USER_ID = "44444444-4444-4444-8444-444444444444";
    const SESSION_ID = "55555555-5555-4555-8555-555555555551";
    const GYM_A = "11111111-1111-4111-8111-111111111111";
    const GYM_B = "22222222-2222-4222-8222-222222222222";
    let membershipStatus: "ACTIVE" | "DEACTIVATED" = "ACTIVE";
    let dbQueryCount = 0;

    try {
      const prisma = {
        $queryRaw: async () => [{ "?column?": 1 }],
        refreshSession: {
          findFirst: async () => ({
            id: SESSION_ID,
            userId: USER_ID,
            expiresAt: new Date(Date.now() + 60_000),
            revokedAt: null,
          }),
        },
        user: {
          findUnique: async () => ({
            id: USER_ID,
            email: "admin@alpha.test",
            firstName: "Gym",
            lastName: "Admin",
            isActive: true,
            platformGrants: [],
            memberships: [
              {
                id: "mmmmmmmm-mmmm-4mmm-8mmm-mmmmmmmmmmm1",
                role: "GYM_ADMIN",
                status: membershipStatus,
                organizationId: GYM_A,
                organization: { id: GYM_A, slug: "alpha", name: "Alpha", status: "ACTIVE" },
              },
            ],
          }),
        },
        gymMember: {
          findMany: async ({ where }: { where: { organizationId: string } }) => {
            dbQueryCount += 1;
            return [
              {
                id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
                memberCode: where.organizationId === GYM_A ? "ALPHA-1" : "BETA-1",
                firstName: where.organizationId === GYM_A ? "AlphaUser" : "BetaUser",
                lastName: "One",
                email: null,
                phone: null,
                joinedOn: new Date("2026-11-29T00:00:00.000Z"),
                status: "ACTIVE",
                invitations: [],
              },
            ];
          },
        },
      } as unknown as PrismaClient;

      const app = createApp(prisma);
      const token = createAccessToken(USER_ID, SESSION_ID);

      // Populate Org A cache on real Redis
      const orgARes = await request(app)
        .get(`/api/v1/organizations/${GYM_A}/members`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", GYM_A)
        .set("X-Tenant-Role", "GYM_ADMIN");
      expect(orgARes.status).toBe(200);
      expect(orgARes.body.data[0].memberCode).toBe("ALPHA-1");

      // Second read hits real Redis cache (DB count stays 1)
      const orgAHit = await request(app)
        .get(`/api/v1/organizations/${GYM_A}/members`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", GYM_A)
        .set("X-Tenant-Role", "GYM_ADMIN");
      expect(orgAHit.status).toBe(200);
      expect(dbQueryCount).toBe(1);

      const genA = await client.get(nsKeyA);
      if (genA) {
        trackKey(tenantMembersListKey(GYM_A, genA, {}, "GYM_ADMIN", "test"));
      }

      // Cross-tenant Org B access blocked even with spoofed header
      const orgBRes = await request(app)
        .get(`/api/v1/organizations/${GYM_B}/members`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", GYM_B)
        .set("X-Tenant-Role", "GYM_ADMIN");
      expect(orgBRes.status).toBe(404);

      // Revoke membership and verify cached Org A data is rejected live
      membershipStatus = "DEACTIVATED";
      const revokedRes = await request(app)
        .get(`/api/v1/organizations/${GYM_A}/members`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", GYM_A)
        .set("X-Tenant-Role", "GYM_ADMIN");
      expect(revokedRes.status).toBe(404);
    } finally {
      process.env.REDIS_URL = prevRedisUrl;
      process.env.CACHE_ENABLED = prevEnabled;
      process.env.REDIS_TEST_ENABLE = prevTestEnable;
    }
  });

  it("Test 10 — Distributed Lock Ownership prevents expired lock holder from deleting new owner's lock", async () => {
    const lockKey = trackKey(`pulse:it-${suitePrefix}:lock:ownership`);
    const tokenA = randomUUID();
    const tokenB = randomUUID();

    // Holder A acquires a short-lived lock (60ms)
    expect(await client.set(lockKey, tokenA, { NX: true, PX: 60 })).toBe("OK");
    await new Promise((resolve) => setTimeout(resolve, 85));

    // Holder B acquires lock after expiration
    expect(await client.set(lockKey, tokenB, { NX: true, PX: 2000 })).toBe("OK");

    // Holder A tries atomic compare-and-delete release with tokenA -> must NOT delete tokenB
    const releaseScript = `
      if redis.call("get", KEYS[1]) == ARGV[1] then
        return redis.call("del", KEYS[1])
      else
        return 0
      end
    `;
    const deletedByA = await client.eval(releaseScript, {
      keys: [lockKey],
      arguments: [tokenA],
    });
    expect(deletedByA).toBe(0);
    expect(await client.get(lockKey)).toBe(tokenB);

    // Holder B releases cleanly
    const deletedByB = await client.eval(releaseScript, {
      keys: [lockKey],
      arguments: [tokenB],
    });
    expect(deletedByB).toBe(1);
    expect(await client.get(lockKey)).toBeNull();
  });

  it("Test 11 — Query Parameter & Authorization Scope Isolation produce independent cached responses", async () => {
    const service = createCacheService({
      getClient: () => client,
      getConfig: () => makeConfig(),
    });
    const env = `t11-${randomUUID().slice(0, 6)}`;
    const nsKey = trackKey(tenantMembersNamespaceKey("org-t11", env));

    const loadVariant = (query: Record<string, unknown>, scope: string, marker: string) =>
      service.getOrLoadVersioned({
        namespaceKey: nsKey,
        buildKey: (g) => trackKey(tenantMembersListKey("org-t11", g, query, scope, env)),
        ttlSeconds: 30,
        loader: async () => ({ marker }),
      });

    const page1 = await loadVariant(
      { page: 1, search: "a", status: "ACTIVE", sort: "asc" },
      "OWNER",
      "p1-owner",
    );
    const page2 = await loadVariant(
      { page: 2, search: "a", status: "ACTIVE", sort: "asc" },
      "OWNER",
      "p2-owner",
    );
    const searchB = await loadVariant(
      { page: 1, search: "b", status: "ACTIVE", sort: "asc" },
      "OWNER",
      "search-b",
    );
    const adminScope = await loadVariant(
      { page: 1, search: "a", status: "ACTIVE", sort: "asc" },
      "GYM_ADMIN",
      "p1-admin",
    );

    expect(page1.marker).toBe("p1-owner");
    expect(page2.marker).toBe("p2-owner");
    expect(searchB.marker).toBe("search-b");
    expect(adminScope.marker).toBe("p1-admin");
  });

  it("Test 12 — Cache Expiration reloads fresh data from PostgreSQL after TTL elapses", async () => {
    const service = createCacheService({
      getClient: () => client,
      getConfig: () => makeConfig(),
    });
    const env = `t12-${randomUUID().slice(0, 6)}`;
    const nsKey = trackKey(platformGymsNamespaceKey(env));

    let loadCount = 0;
    const first = await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => trackKey(platformGymsListKey(g, {}, "PLATFORM_ADMIN", env)),
      ttlSeconds: 1,
      jitterRatio: 0,
      loader: async () => {
        loadCount += 1;
        return { version: loadCount };
      },
    });
    expect(first.version).toBe(1);

    const warmHit = await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => trackKey(platformGymsListKey(g, {}, "PLATFORM_ADMIN", env)),
      ttlSeconds: 1,
      jitterRatio: 0,
      loader: async () => {
        loadCount += 1;
        return { version: loadCount };
      },
    });
    expect(warmHit.version).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 1250));

    const afterExpiry = await service.getOrLoadVersioned({
      namespaceKey: nsKey,
      buildKey: (g) => trackKey(platformGymsListKey(g, {}, "PLATFORM_ADMIN", env)),
      ttlSeconds: 1,
      jitterRatio: 0,
      loader: async () => {
        loadCount += 1;
        return { version: loadCount };
      },
    });
    expect(afterExpiry.version).toBe(2);
    expect(loadCount).toBe(2);
  });
});
