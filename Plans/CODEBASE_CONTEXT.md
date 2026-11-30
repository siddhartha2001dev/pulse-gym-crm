# PULSE CRM — Codebase Context for Coding Agents

**Snapshot date:** 2026-11-30
**Completed phases:**

- Phase 00 — Backend Architecture Standardization & Controller Refactoring
- Phase 01 — RBAC, Authentication & Multi-Tenant Security Hardening
- Phase 02 — Centralized Audit Logs & Activity Tracking System
- Phase 02.5 — Redis Smart Caching & Performance Optimization
- Phase 02.6 — Redis Bug Fixes, Cache Consistency & Reliability Hardening

Use this document alongside [`AGENTS.md`](./AGENTS.md), [`BACKEND_STANDARDS.md`](./BACKEND_STANDARDS.md), [`RBAC.md`](./RBAC.md), [`AUDIT_LOGGING.md`](./AUDIT_LOGGING.md), [`CACHING_STRATEGY.md`](./CACHING_STRATEGY.md), [`IMPLEMENTATION_STATUS.md`](./IMPLEMENTATION_STATUS.md), and [`PRD.md`](./PRD.md).

---

## 1. Repository & Workspace Structure

Application workspace lives in `../Pulse/` using **npm workspaces** (`"type": "module"`), with all markdown documentation kept inside `Plans/`:

- `../Pulse/shared/` (`@workspira/shared`): Shared portal/app constants and types (`../Pulse/shared/src/index.ts`). Must be built before `server` and `client` typechecks.
- `../Pulse/server/` (`@workspira/server`): Express 5 + TypeScript + Prisma 7 (PostgreSQL via `@prisma/adapter-pg`) + `node-redis` (`redis`) backend.
- `../Pulse/client/` (`@workspira/client`): React 19 + Vite 7 + `@tanstack/react-query` SPA.
- `../Pulse/docker/`: Multi-stage `server.Dockerfile` and `client.Dockerfile`, orchestrated via `../Pulse/docker-compose.yml` (`redis`, `server`, `client`).
- `../Plans/`: All product specs, architecture, security, audit, caching, roadmap, and context markdown files.

---

## 2. Architecture & Coding Rules (Mandatory)

1. **Module Layout** (`server/src/modules/<Domain>_module/`):
   - `route.ts` -> wires middlewares (`attachDatabase`, `requireDatabase`, auth/RBAC policy, `validateRequest`) and HTTP handlers only.
   - `controller.ts` -> named `async function` handlers returning `Promise<void>`, each wrapped in an explicit `try { ... } catch (error) { next(error); }`. Extracts validated inputs/context, delegates to `service.ts`, returns JSON (`{ data }` / `{ data, pagination }` / `204` empty). No raw Prisma/Redis calls.
   - `service.ts` -> business rules, Prisma `$transaction` orchestration, post-commit Redis cache invalidation, and `recordAuditEvent` persistence. No Express `Request`/`Response` access.
   - `repository.ts` -> Prisma queries/mutations accepting `PrismaClient | Prisma.TransactionClient`, scoped by `organizationId` for tenant-owned tables.
   - `schema.ts`, `types.ts`, `policy.ts` (when needed), `index.ts`.
2. **Error Handling**: Throw `AppError` (`server/src/errors/AppError.ts`); centralized [`server/src/middlewares/errorHandler.ts`](../Pulse/server/src/middlewares/errorHandler.ts) maps Prisma errors (`P2002` -> 409, `P2025` -> 404, `P2003` -> 400, `P2024`/`P2028`/`P2034` -> 503) and logs safe non-sensitive errors without leaking stack traces or DB credentials.
3. **TypeScript & Lint Discipline**: `strict: true`, `noUncheckedIndexedAccess: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, `@typescript-eslint/no-explicit-any`, `@typescript-eslint/consistent-type-imports`, ESLint `--max-warnings=0`, Prettier. Relative ESM imports in `server/src/` use `.js` extensions (`NodeNext`).

---

## 3. Database Schema & Migrations (`server/prisma/`)

- **Schema:** [`server/prisma/schema.prisma`](../Pulse/server/prisma/schema.prisma) (PostgreSQL, Prisma generated into `server/src/generated/prisma/`).
- **Applied migrations (8 total, forward-only and non-destructive):**
  1. `20261116172547_init`
  2. `20261129120000_rbac_foundation`
  3. `20261129143000_gym_provisioning_invitations`
  4. `20261129150000_platform_gym_lifecycle`
  5. `20261129170000_member_trainer_foundation`
  6. `20261129171000_trainer_invitation_details`
  7. `20261129221500_audit_logs_foundation`
  8. `20261129224500_query_performance_indexes`
- **Active implemented models:**
  - `Organization` (`PROVISIONING | ACTIVE | SUSPENDED | ARCHIVED`), `User`, `PlatformRoleGrant` (`PLATFORM_ADMIN`), `Membership` (`OWNER | GYM_ADMIN | TRAINER | MEMBER`), `RefreshSession`
  - `GymProvisioningInvitation`, `WorkspaceInvitation`
  - `GymMember`, `TrainerProfile`
  - `Activity`, `AuditLog` (`scope: PLATFORM | TENANT`, `outcome: SUCCESS | FAILURE | DENIED`, `severity: INFO | WARNING | CRITICAL`, sanitized `previousValue`/`newValue`/`metadata`)
- **Schema-only placeholders for later phases (no routes/services/UI yet):** `Lead`, `Client`, `Project`, `Task`.

---

## 4. Implemented Modules & API Surface (`server/src/`)

Composed in [`server/src/app.ts`](../Pulse/server/src/app.ts), listening in [`server/src/server.ts`](../Pulse/server/src/server.ts). Global `/api` CORS allows `Content-Type, Authorization, X-Tenant-Id, X-Tenant-Role` and sets `Cache-Control: no-store`.

### Auth & Security (`User_module/` + `common/security/` + `middlewares/`)

- `POST /api/v1/auth/register` (rate-limited)
- `POST /api/v1/auth/login` (rate-limited; failed logins emit best-effort `AUTH_LOGIN_FAILED` audit events + `securityLogger`)
- `POST /api/v1/auth/refresh` (trusted-origin CSRF check, rate-limited, atomic refresh-token rotation with concurrency grace window & replay detection revoking sessions)
- `POST /api/v1/auth/logout` (trusted-origin check)
- `GET /api/v1/auth/me` (`requireUser()`)
- **Policy layers (`server/src/modules/User_module/policy.ts` + `common/security/permissions.ts`):**
  - `requireUser()` -> HS256 JWT verification + live `RefreshSession` & `User.isActive` check.
  - `requirePlatformAdmin()` + `requirePlatformPermission(...)` -> platform portal only; does **not** grant tenant access.
  - `requireTenantAccess()` + `requireTenantPermission(...)` -> resolves one single active `Membership` for `:organizationId` / `X-Tenant-Id` and optional `X-Tenant-Role` (defaults to least-privilege role when multi-role, fails closed with `404` anti-enumeration when user has no membership in that gym, and blocks `SUSPENDED`/`ARCHIVED` orgs).
  - Helper guards prepared for future phases: `requireMemberOwnership` (`Member_module/policy.ts`) and `requireTrainerAssignment` (`Trainer_module/policy.ts`, currently fails closed until `TrainerAssignment` exists).

### Master Admin Portal Composition (`MasterAdmin_module/` + `Gym_module/` + `Audit_module/` + `common/cache/`)

`server/src/app.ts` mounts `/api/v1/platform` once through `createMasterAdminRoutes(database)` (`MasterAdmin_module/route.ts`), keeping all platform endpoints under a single portal entrypoint while delegating specialized domain persistence:

- `GET /api/v1/platform/me` (`MasterAdmin_module`, `platform.dashboard.read`) — verified Master Admin identity, platform roles, permissions, and capabilities
- `GET /api/v1/platform/gyms` (`Gym_module`, `platform.gym.read`) — Redis cached (`60s` TTL)
- `POST /api/v1/platform/gyms` (`Gym_module`, `platform.gym.create`) — transactional + audit + Brevo/dev invite link + invalidates platform gyms cache
- `PATCH /api/v1/platform/gyms/:organizationId` (`Gym_module`, `platform.gym.manage`) — update/suspend/reactivate + audit + invalidates cache
- `DELETE /api/v1/platform/gyms/:organizationId` (`Gym_module`, `platform.gym.archive`) — soft archive + deactivates memberships + revokes pending invites + audit + invalidates cache
- `POST /api/v1/platform/gyms/:organizationId/invitation/resend` (`Gym_module`, `platform.gym.invite`) — revokes old invite, issues fresh one + audit + invalidates cache
- `POST /api/v1/gym-invitations/accept` (`Gym_module`, rate-limited) — handles both `GymProvisioningInvitation` and `WorkspaceInvitation` atomically + audit + invalidates relevant cache

### Gym Members & Trainers (`Member_module/` & `Trainer_module/`)

- `GET /api/v1/organizations/:organizationId/members` (`member.read`) — Redis cached (`30s` TTL)
- `POST /api/v1/organizations/:organizationId/members` (`member.manage`) — optional workspace invite + audit + invalidates tenant members cache
- `PATCH /api/v1/organizations/:organizationId/members/:memberId` (`member.manage`) — update/deactivate/reactivate + audit + invalidates tenant members cache
- `GET /api/v1/organizations/:organizationId/trainers` (`staff.manage`) — Redis cached (`60s` TTL)
- `POST /api/v1/organizations/:organizationId/trainers` (`staff.manage`) — invites trainer (`WorkspaceInvitation`) + audit + invalidates tenant trainers cache
- `PATCH /api/v1/organizations/:organizationId/trainers/:trainerId` (`staff.manage`) — updates `TrainerProfile` + syncs `Membership` status + audit + invalidates tenant trainers cache

### Centralized Audit Logs (`Audit_module/`)

- `GET /api/v1/platform/audit-logs/filter-options` (`platform.audit.read`)
- `GET /api/v1/platform/audit-logs` (`platform.audit.read`) — paginated/filtered search, strictly scoped to `scope: "PLATFORM"` (uncached by security policy)
- `GET /api/v1/platform/audit-logs/:auditLogId` (`platform.audit.read`)
- `sanitize.ts` recursively redacts sensitive keys (`password`, `token`, `secret`, `authorization`, `cookie`, etc.); `service.ts` also exposes `getTenantAuditLogs` / `getTenantAuditLogById` prepared for future tenant audit UI.

### Redis Caching & Readiness (`config/redis.config.ts`, `infrastructure/redis/`, `common/cache/`)

- `GET /api/v1/health` -> unchanged API + DB health check (`{ data: { status, service, database } }`).
- `GET /api/v1/health/ready` -> API + DB + Redis connectivity status (`{ data: { status, service, database, redis } }`).
- `GET /api/v1/platform/cache/metrics` (`requireUser`, `requirePlatformAdmin`, `requirePlatformPermission("platform.settings.read")`) -> live hit/miss/fallback/error/lock/latency metrics.
- Redis is **optional**: `disableOfflineQueue: true`, bounded connect/command timeouts, circuit-breaker fast bypass on outage, stampede protection (`inFlight` single-flight + `SET NX PX` Lua mutex), jittered TTLs, `v2` non-reusable UUID namespace generations (`cache.namespace.ts`), post-commit invalidation (`registerUser` included) with pending-invalidation recovery, and automatic fallback to PostgreSQL when Redis is down/disabled.
- Real Redis 12-scenario suite lives at `../Pulse/server/src/common/cache/tests/redis.integration.test.ts` (`REDIS_INTEGRATION_URL`).
- **Never cached:** passwords/hashes, JWT/refresh/invite tokens, active sessions, RBAC/entitlement checks, payment/attendance/medical records, or audit logs.

---

## 5. Frontend Architecture (`client/src/`)

- Entry [`client/src/main.tsx`](../Pulse/client/src/main.tsx) wraps [`client/src/App.tsx`](../Pulse/client/src/App.tsx) in `QueryClientProvider` using [`client/src/lib/queryClient.ts`](../Pulse/client/src/lib/queryClient.ts).
- [`client/src/lib/apiClient.ts`](../Pulse/client/src/lib/apiClient.ts) holds the in-memory `accessToken`, coalesces `/api/v1/auth/refresh`, attaches `Authorization`, `X-Tenant-Id`, `X-Tenant-Role`, and clears `queryClient.clear()` on logout/session expiry/user switch.
- Portal routing supports:
  - Pulse Control (Master Admin): `/platform/*` (verifying `GET /api/v1/platform/me` via [`client/src/portals/platform/api/masterAdminApi.ts`](../Pulse/client/src/portals/platform/api/masterAdminApi.ts) and `queryKeys.masterAdminContext` in `App.tsx`, alongside Gym Provisioning & Management and Audit Logs in [`client/src/portals/platform/pages/AuditLogsPage.tsx`](../Pulse/client/src/portals/platform/pages/AuditLogsPage.tsx) backed by [`client/src/features/audit/`](../Pulse/client/src/features/audit/hooks/useAuditLogs.ts)).
  - Pulse Business (`OWNER` / `GYM_ADMIN`), Pulse Coach (`TRAINER`), Pulse Active (`MEMBER`): tenant routes `/gym/:gym/...` including implemented `GymMembersPage` and `GymTrainersPage` (remaining phase modules are shell placeholders).

---

## 6. Runtime, Docker & Verification Commands

- **Docker Compose** (`docker-compose.yml`): runs `redis` (`redis:7-alpine`, port `6379`), `server` (port `4000`, waits on `redis` healthy, auto-syncs `workspira-node-modules` when `package-lock.json` changes, runs `db:generate` + `prisma migrate deploy` + `tsx watch`, exposes `/api/v1/health`), and `client` (port `5173`, waits on `server` healthy).
- **Primary CI check:**
  ```bash
  npm run ci
  ```
  Runs `format:check`, `lint` (`eslint . --max-warnings=0`), `typecheck` (`db:generate`, `shared` build, workspace `tsc --noEmit`), `test` (`vitest run` across `server`), and `build`.
  Note: `server/src/database.integration.test.ts` and `server/src/common/cache/tests/redis.integration.test.ts` skip automatically when `TEST_DATABASE_URL` or `REDIS_INTEGRATION_URL` are unset (all unit and Express mock-harness integration tests run offline without external DB/Redis).
- **Schema validation / migrations (run from `server/` or with `--schema server/prisma/schema.prisma`):**
  ```bash
  npx prisma validate --schema server/prisma/schema.prisma
  cd server && npx prisma migrate deploy && npx prisma migrate status
  ```

---

## 7. Next Planned / Deferred Work (For Roadmap Continuity)

1. CRM Leads, Plans, Subscriptions, Invoices & Payments modules (`Leads` placeholder model already in `schema.prisma`).
2. `TrainerAssignment` & `BranchGrant` workflows (activating `requireTrainerAssignment` beyond fail-closed default).
3. Tenant Audit Logs REST routes & Gym Super Admin UI (building on existing `getTenantAuditLogs` / `getTenantAuditLogById` in `Audit_module/service.ts`).
4. Attendance, Workouts, and Member Self-Service portal flows (`requireMemberOwnership` guard already implemented).
5. Production hardening before multi-instance deploy: Redis-backed distributed rate limiting (`rateLimiter.ts` is currently single-instance in-memory) and Platform Admin MFA.
