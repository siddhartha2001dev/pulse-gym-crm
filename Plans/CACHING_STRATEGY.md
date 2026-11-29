# PULSE — Caching Strategy & Performance Architecture

## 1. Architectural Role

Redis is an **optional, non-authoritative read optimization layer** integrated into PULSE CRM via the official `node-redis` client (`redis`).

- **PostgreSQL remains the single source of truth** for authentication, RBAC, tenant isolation, transactions, and audit logs.
- If Redis is disabled (`CACHE_ENABLED=false` or unset `REDIS_URL`) or becomes unreachable at startup or runtime, all cached endpoints automatically and safely fall back to PostgreSQL without crashing or rejecting requests.
- Caching is implemented strictly at the **service layer** (`server/src/modules/*/service.ts`), never inside controllers (`controller.ts`) and never replacing authorization middleware.

---

## 2. Infrastructure & Resilience Configuration

Managed in `server/src/config/redis.config.ts` and `server/src/infrastructure/redis/`:

- **Shared process client**: Single `node-redis` connection pool per Express server instance (`initializeRedisClient()`, `getRedisClient()`, `disconnectRedisClient()`).
- **Graceful shutdown**: Closed alongside Prisma on `SIGINT`/`SIGTERM` in `server/src/server.ts`.
- **Disabled offline queue**: `disableOfflineQueue: true` prevents unbounded memory growth when Redis is disconnected.
- **Bounded timeouts & reconnect**:
  - `REDIS_CONNECT_TIMEOUT_MS` (default `2000`)
  - `REDIS_COMMAND_TIMEOUT_MS` (default `1000`) enforced on every Redis operation via `Promise.race`
  - `REDIS_MAX_RETRIES` (default `3`) with bounded exponential backoff
- **Payload cap**: `CACHE_MAX_PAYLOAD_BYTES` (default `524288` / 512 KB) skips caching oversized payloads (`payloadSkips` metric).
- **Forbidden commands**: Application code never executes Redis `KEYS`, `FLUSHALL`, or `FLUSHDB`.

---

## 3. Cache Key Namespacing & Tenant Isolation

All keys are built deterministically in `server/src/common/cache/cache.keys.ts`:

```text
pulse:{env}:v1:{scope}:...
```

| Dataset                  | Namespace Version Key                       | Data Key Pattern                                                 | TTL |
| ------------------------ | ------------------------------------------- | ---------------------------------------------------------------- | --- |
| Platform Gyms List       | `pulse:{env}:v1:platform:gyms:ns`           | `pulse:{env}:v1:platform:gyms:v{ver}:list:{queryHash}`           | 60s |
| Tenant Gym Members List  | `pulse:{env}:v1:tenant:{orgId}:members:ns`  | `pulse:{env}:v1:tenant:{orgId}:members:v{ver}:list:{queryHash}`  | 30s |
| Tenant Gym Trainers List | `pulse:{env}:v1:tenant:{orgId}:trainers:ns` | `pulse:{env}:v1:tenant:{orgId}:trainers:v{ver}:list:{queryHash}` | 60s |

Notes:

- Query parameters are canonicalized (sorted keys) and hashed with SHA-256 (`hashQueryParams`).
- Every cached write adds +/- 10% TTL jitter to prevent synchronized cache expiry storms.
- ISO timestamp fields (`createdAt`, `updatedAt`, `joinedOn`, `invitationExpiresAt`) are safely restored as `Date` objects upon cache hit.

---

## 4. Non-Cacheable Sensitive Datasets

Defined in `NON_CACHEABLE_DATASETS` (`server/src/common/cache/cache.constants.ts`), these datasets must **never** be stored in Redis cache entries:

- Passwords and password hashes
- Access tokens, refresh tokens, and opaque invitation tokens
- Active authentication sessions and CSRF decisions
- RBAC authorization decisions, tenant membership gates, and permission checks
- Member-to-trainer assignment entitlement checks
- Financial/payment records, attendance records, and medical/health notes
- Centralized audit logs (`AuditLog` reads and queries always hit PostgreSQL directly)

Every API request continues to authenticate and authorize against live PostgreSQL RBAC/tenant state before cached business data is accessed.

---

## 5. Cache-Aside Flow, Stampede Protection & Post-Commit Invalidation

Implemented in `server/src/common/cache/cache.service.ts` and `cache.invalidation.ts`:

1. **Read Path (`getOrLoadVersioned`)**:
   - Read current namespace version (`ns` key, defaulting to `1`).
   - Check versioned key (`:v{version}:...`). On valid JSON hit, increment `hits` and return immediately.
   - On miss, coalesce concurrent in-process callers via the `inFlight` map (`coalescedRequests`).
   - Acquire short-lived Redis mutex (`SET lock:{key} {token} NX PX 3000`). Other processes wait briefly (`120ms` max) for population before falling back.
   - Load from PostgreSQL via `loader()`.
   - Re-verify the namespace version has not changed while `loader()` executed (prevents stale concurrent DB reads from populating after an invalidation).
   - Store serialized payload with jittered TTL and release the distributed lock safely using compare-and-delete Lua (`EVAL`).

2. **Invalidation Matrix (Strictly Post-Commit)**:
   - All invalidations bump the domain's namespace version via Redis `INCR` **after** `database.$transaction(...)` commits:
     - `provisionGym`, `updateGym`, `archiveGym`, `resendGymInvitation`, `acceptGymInvitation` -> `invalidatePlatformGymsCache()`
     - `createGymMember`, `updateGymMember` -> `invalidateTenantMembersCache(organizationId)`
     - `createGymTrainer`, `updateGymTrainer` -> `invalidateTenantTrainersCache(organizationId)`
     - `acceptWorkspaceInvitation` -> `invalidateTenantTrainersCache(orgId)` or `invalidateTenantMembersCache(orgId)` based on role

---

## 6. Database Query & Index Optimizations

- **Column projection pruning**:
  - `Gym_module/repository.ts` (`listOrganizations`): explicit `select` excludes unused `archivedAt`.
  - `Member_module/repository.ts` (`listMembers`): explicit `select` excludes `notes`, `userId`, `organizationId`, `createdAt`, and `updatedAt`.
  - `Trainer_module/repository.ts` (`listTrainers`): explicit `select` prunes `TrainerProfile` metadata columns and `user.id`.
- **Non-destructive covering indexes** (`20261129224500_query_performance_indexes`):
  - `GymProvisioningInvitation(organizationId, createdAt)`
  - `Membership(organizationId, role)`
  - `WorkspaceInvitation(organizationId, role, status, expiresAt)` and `(memberId, createdAt)`
  - `GymMember(organizationId, status, lastName, firstName)`

---

## 7. Frontend Data-Fetching Optimization

Implemented in `client/src/lib/queryClient.ts`, `client/src/lib/apiClient.ts`, `client/src/App.tsx`, and `client/src/features/audit/hooks/useAuditLogs.ts` using `@tanstack/react-query`:

- Request deduplication, automatic `AbortSignal` cancellation, and selective `staleTime` (`30s` members / `60s` gyms & trainers / `15s` audit logs).
- `useAuditLogs` debounces text search queries (`250ms`) and keeps previous paginated results during filter transitions.
- Scoped query keys (`[scope, userId, organizationId, role, resource]`) combined with automatic `queryClient.clear()` on logout, session expiration, and user switches prevent stale cross-user or cross-tenant data in memory.

---

## 8. Observability Endpoints

- `GET /api/v1/health`: Existing health check (unchanged response contract).
- `GET /api/v1/health/ready`: Readiness report including PostgreSQL status and non-sensitive Redis connectivity (`configured`, `enabled`, `connected`, `status`, `latencyMs`).
- `GET /api/v1/platform/cache/metrics`: Protected by `requireUser()`, `requirePlatformAdmin()`, and `requirePlatformPermission("platform.settings.read")`; returns live Redis health and cache metrics (`hits`, `misses`, `hitRatio`, `errors`, `fallbacks`, `invalidationFailures`, `lockAcquisitions`, `coalescedRequests`, `commandLatencyMs`).

---

## 9. Measured Performance Results (Neon PostgreSQL + Local `redis:7-alpine`)

Measured locally across 12 iterations per read path against live `neondb`:

| Operation         | Baseline Postgres (p50 / p95) | Warm Redis Cache (p50 / p95) | Payload Size (Before -> After) |
| ----------------- | ----------------------------- | ---------------------------- | ------------------------------ |
| `listGyms`        | 506.91 ms / 723.29 ms         | 0.86 ms / 1.63 ms            | 1569 B -> 1477 B               |
| `listGymMembers`  | 528.21 ms / 616.51 ms         | 0.92 ms / 2.23 ms            | 871 B -> 514 B (~41% smaller)  |
| `listGymTrainers` | 580.73 ms / 630.77 ms         | 0.82 ms / 1.89 ms            | 1927 B -> 759 B (~61% smaller) |

- Warm read session: `hits: 36`, `misses: 3`, `hitRatio: 0.9231`, `errors: 0`, `fallbacks: 0`, Redis command latency `avg: 0.66 ms` / `p95: 1.57 ms`.
- Redis-unavailable fallback check (`listGymMembers`, 5 iterations): `p50: 543.46 ms`, `fallbacks: 5`, `errors: 0` (100% continuity).
