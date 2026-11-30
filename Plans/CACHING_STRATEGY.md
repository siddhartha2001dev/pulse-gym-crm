# PULSE — Caching Strategy & Performance Architecture (Phase 02.6 Hardened)

## 1. Architectural Role

Redis is an **optional, non-authoritative read optimization layer** integrated into PULSE CRM via the official `node-redis` client (`redis`).

- **PostgreSQL remains the single source of truth** for authentication, RBAC, tenant isolation, transactions, and audit logs.
- If Redis is disabled (`CACHE_ENABLED=false` or unset `REDIS_URL`), disconnected, or experiencing repeated timeouts, eligible business reads fall back safely to PostgreSQL without crashing or blocking application requests.
- Caching is implemented strictly inside `server/src/modules/*/service.ts` via `server/src/common/cache/`, never inside controllers (`controller.ts`) and never replacing authorization middleware.

---

## 2. Phase 02.6 Defect Findings & Corrections

An audit and live Redis 7 reproduction of Phase 02.5 identified and resolved the following caching defects:

1. **First-Invalidation Stale Read Bug (Resolved):**
   - _Before (`v1`):_ `readNamespaceVersion()` defaulted a missing Redis `ns` key to `1`, while `invalidateNamespaces()` ran `INCR` on the missing key. Real Redis initializes a missing key to `0` before `INCR`, returning `1` — leaving the active namespace unchanged at `:v1:` and returning stale cached data until TTL expiry.
   - _After (`v2`):_ Missing namespace metadata is initialized atomically via `SET <generationKey> <randomUUID> NX EX 3600` (`NamespaceGenerationManager.resolveOrInitializeGeneration`), and invalidation rotates to a brand-new `randomUUID()` via `SET <generationKey> <newUUID> EX 3600`.
2. **Fake Redis `INCR` Divergence (Resolved):**
   - `InMemoryFakeRedis.incr()` previously initialized missing keys to `"1"` (returning `2`), masking the first-invalidation bug in unit tests. It now initializes missing keys to `"0"` (returning `1`) and preserves existing TTLs to match real Redis semantics.
3. **Eviction Version Reuse & Unbounded Namespace Keys (Resolved):**
   - With `--maxmemory 128mb --maxmemory-policy allkeys-lru` in `docker-compose.yml`, evicting a numeric `:ns` key and later recreating `1` could reactivate stale cached payloads. Using non-reusable `randomUUID()` generations with bounded `EX 3600` metadata TTL guarantees evicted or expired namespaces never collide with prior generations.
4. **Missing Self-Service Registration Invalidation (Resolved):**
   - `User_module/auth/service.ts` (`registerUser`) creates a new `Organization` and now invokes `invalidatePlatformGymsCache()` strictly after transaction commit.
5. **Missing Scope Isolation & Invalidation Outage Recovery (Resolved):**
   - Cache keys now include authorization projection scope (`s:{scope}`).
   - Added a consecutive-failure circuit breaker (`CLOSED` / `OPEN` / `HALF_OPEN`), bounded invalidation retries, and a `pendingInvalidations` queue that bypasses stale namespaces until Redis recovers (`onRedisRecovered()`).

---

## 3. Infrastructure, Outage Resilience & Eviction Policy

Managed in `server/src/config/redis.config.ts`, `server/src/infrastructure/redis/`, and `server/src/common/cache/`:

- **Shared process client:** Single `node-redis` connection per Express server instance (`initializeRedisClient()`, `getRedisClient()`, `disconnectRedisClient()`), closed on `SIGINT`/`SIGTERM` in `server/src/server.ts`.
- **Disabled offline queue:** `disableOfflineQueue: true` avoids unbounded request buffering when disconnected.
- **Bounded timeouts & reconnect:**
  - `REDIS_CONNECT_TIMEOUT_MS` (default `2000`)
  - `REDIS_COMMAND_TIMEOUT_MS` (default `1000`) enforced on every Redis command via `Promise.race`
  - Bounded exponential reconnection (up to `15s` cap in development/production; bounded to `maxRetries` in `test`)
- **Circuit Breaker:** Opens for `5000ms` after `3` consecutive Redis failures so outage reads immediately bypass Redis without stalling `commandTimeoutMs` per request, probing once in `HALF_OPEN` after cooldown.
- **Eviction & Memory Policy Implications (`docker-compose.yml`):**
  - Local Redis runs with `--maxmemory 128mb --maxmemory-policy allkeys-lru` and AOF enabled.
  - Because `allkeys-lru` can evict either data entries or `:generation` keys under memory pressure, UUID generations + bounded payload TTLs (`30s`–`60s`) ensure eviction never reactivates stale data.
  - Memory consumption (`usedMemoryBytes`, `usedMemoryHuman`, `maxMemoryBytes`, `maxMemoryPolicy`) is exposed safely via `GET /api/v1/platform/cache/metrics`.
  - Production deployments should never expose Redis publicly, and should configure Redis ACL authentication (`REDIS_URL` with credentials) and TLS (`rediss://`).
- **Forbidden commands:** Application handlers never invoke `KEYS`, `FLUSHALL`, or `FLUSHDB`.

---

## 4. `v2` Cache Key Format & Schema Migration

All keys follow the `v2` schema (`server/src/common/cache/cache.keys.ts`):

```text
pulse:{env}:v2:{scope}:...
```

| Dataset                  | Generation Key                                      | Data Key Pattern                                                             | Payload TTL | Namespace TTL |
| ------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------- | ----------- | ------------- |
| Platform Gyms List       | `pulse:{env}:v2:platform:gyms:generation`           | `pulse:{env}:v2:platform:gyms:g:{uuid}:s:{scope}:list:{queryHash}`           | 60s         | 3600s         |
| Tenant Gym Members List  | `pulse:{env}:v2:tenant:{orgId}:members:generation`  | `pulse:{env}:v2:tenant:{orgId}:members:g:{uuid}:s:{scope}:list:{queryHash}`  | 30s         | 3600s         |
| Tenant Gym Trainers List | `pulse:{env}:v2:tenant:{orgId}:trainers:generation` | `pulse:{env}:v2:tenant:{orgId}:trainers:g:{uuid}:s:{scope}:list:{queryHash}` | 60s         | 3600s         |

### Rolling Migration Behavior (`v1` → `v2`)

- `v2` keys are isolated from legacy `v1` keys (`pulse:{env}:v1:...`).
- Legacy `v1` keys expire automatically within their `30s`–`60s` TTLs without flushing unrelated Redis data.
- During a rolling deploy with mixed `v1`/`v2` instances, ensure short TTL boundaries (`<= 60s`) or drain old instances cleanly so stale `v1` writers do not outlive the rollout window.

---

## 5. Non-Cacheable Sensitive Datasets & Tenant Security

Defined in `NON_CACHEABLE_DATASETS` (`server/src/common/cache/cache.constants.ts`), never cached in Redis:

- Passwords / password hashes, access/refresh/invitation tokens, active sessions
- RBAC authorization decisions, membership/trainer-assignment entitlement checks
- Payment transactions, live attendance, fitness/medical notes, audit logs

Every API request authenticates and enforces live PostgreSQL RBAC (`requireUser`, `requirePlatformAdmin`, `requireTenantAccess`, permission checks) **before** cached business DTOs are returned. Cache keys never act as authorization boundaries.

---

## 6. Concurrency, Post-Commit Invalidation & Recovery Guarantees

1. **Read & Concurrent Fill Protection (`cache.service.ts`):**
   - Resolve active UUID generation (`resolveOrInitializeGeneration`); concurrent misses on missing metadata converge via `SET NX` + `GET` to one authoritative generation.
   - Coalesce concurrent in-process callers via `inFlight` and coordinate cross-process refills via `SET lock:{key} {lockToken} NX PX 3000` with atomic compare-and-delete Lua (`EVAL`).
   - Immediately before writing the DB result to Redis, `readGeneration` verifies the active generation is still the original generation (and not queued in `pendingInvalidations`). Otherwise the stale fill is discarded (`staleFillDiscards += 1`).
2. **Post-Commit Invalidation Matrix (`cache.invalidation.ts`):**
   - `Platform Gyms`: `provisionGym`, `updateGym`, `archiveGym`, `resendGymInvitation`, `acceptGymInvitation`, `registerUser`
   - `Tenant Members`: `createGymMember`, `updateGymMember`, `acceptWorkspaceInvitation(MEMBER)`
   - `Tenant Trainers`: `createGymTrainer`, `updateGymTrainer`, `acceptWorkspaceInvitation(TRAINER)`
   - Rolled-back PostgreSQL transactions never invoke invalidation and never emit committed audit records.
3. **Failure Recovery & Remaining Multi-Instance Limitation:**
   - If Redis invalidation fails after bounded retry (`INVALIDATION_RETRY_ATTEMPTS = 1`), the namespace is recorded in `pendingInvalidations`. Reads on that instance bypass Redis directly to PostgreSQL until Redis recovers and `onRedisRecovered()` / `reconcilePendingInvalidations()` rotates the generation.
   - **Explicit limitation (deferred durable outbox):** Because a PostgreSQL transactional invalidation outbox was not added in Phase 02.6, if Instance A commits a DB mutation during a Redis outage and crashes before Redis recovers (or if Instance B still has a warm pre-outage cache entry), Instance B may serve cached data up to the bounded payload TTL (**max 30s for members, max 60s for gyms/trainers**). Security, auth, RBAC, and audit operations are unaffected.

---

## 7. Frontend Synchronization (`@tanstack/react-query`)

- Managed in `client/src/lib/queryClient.ts`, `client/src/lib/apiClient.ts`, `client/src/App.tsx`, and `client/src/features/audit/hooks/useAuditLogs.ts`.
- Query keys include `[portal, userId, organizationId, role, resource]`; mutations invalidate relevant query keys after success; `setAuthSessionState` (user change) and `clearAuthSessionState` (logout / session expiry) run `queryClient.clear()`.

---

## 8. Integration Tests & Measured Benchmarks (`neondb` + `redis:7-alpine`)

- **Real Redis Suite (`server/src/common/cache/tests/redis.integration.test.ts`):** All 12 mandatory scenarios pass against live `redis:7-alpine` (first invalidation, namespace eviction, concurrent initialization, concurrent read/mutation race, transaction rollback, Redis outage + recovery, cross-tenant isolation, live permission revocation, distributed lock ownership, query/scope key isolation, and TTL expiration).

Measured in `bench-v2.ts` against live Neon PostgreSQL and local `redis:7-alpine`:

| Operation                       | Cold / Postgres Latency   | Warm Redis Cache (p50 / p95) | Notes                                |
| ------------------------------- | ------------------------- | ---------------------------- | ------------------------------------ |
| `listGyms`                      | `574.31 ms`               | `0.56 ms` / `1.58 ms`        | 1 DB query cold → 0 DB queries warm  |
| `listGymMembers`                | `609.43 ms`               | `0.83 ms` / `1.83 ms`        | Role-scoped `v2` key                 |
| `listGymTrainers`               | `2144.80 ms`              | `0.85 ms` / `1.64 ms`        | Role-scoped `v2` key                 |
| `invalidatePlatformGymsCache`   | —                         | `0.38 ms` / `0.70 ms`        | UUID generation rotation             |
| 10-way concurrent cold burst    | `491.88 ms` total         | —                            | 9 requests coalesced, 1 DB query     |
| Redis-down fallback (`members`) | `497.70 ms` / `607.37 ms` | —                            | `fallbacks: 5`, `bypasses: 5`, 0 err |

- Warm + burst metrics: `commandLatencyMs` `avg: 0.47 ms` / `p95: 0.97 ms`, `errors: 0`, `staleFillDiscards: 0`.

---

## 9. Permanent Requirements for Future Modules Using Redis

Every future PULSE module introducing Redis caching **must**:

1. Document caching eligibility (must not belong to `NON_CACHEABLE_DATASETS`).
2. Use `v2` UUID generation namespaces via `cacheService.getOrLoadVersioned` (no raw Redis calls in controllers/repositories, no `INCR` on missing namespaces).
3. Include tenant ID, query hash, and authorization projection `scope` in cache keys.
4. Set explicit bounded payload TTL (`<= 60s` unless justified) and explicit DTO `select` projections.
5. Register all mutating operations in `CACHE_INVALIDATION_MATRIX` (`cache.invalidation.ts`) and invoke invalidation strictly **after** PostgreSQL `$transaction` commits.
6. Add real-Redis regression coverage (first invalidation, tenant isolation, rollback, outage fallback).
