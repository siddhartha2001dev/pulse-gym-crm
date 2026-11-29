# PULSE — RBAC, Authentication & Multi-Tenant Security Architecture

This document specifies the enforced Phase 01 authentication, authorization, RBAC, session, and tenant-isolation architecture for PULSE.

---

## 1. Layered Authorization Model

Every protected endpoint evaluates applicable authorization layers in order:

1. **Layer 1 — Authentication**: Verifies the `Bearer` HS256 JWT access token (`alg === "HS256"`, `typ === "JWT"`, `iss`, `aud`, `exp`, HMAC-SHA256 signature via `timingSafeEqual`).
2. **Layer 2 — Session Authorization**: Verifies that the token's `sid` references an active, unrevoked, unexpired `RefreshSession` row and an active `User` (`isActive === true`).
3. **Layer 3 — Platform Authorization**: Verifies `PlatformRoleGrant` (`PLATFORM_ADMIN`) independently of tenant memberships.
4. **Layer 4 — Tenant Authorization**: Verifies active `Membership` within the target `organizationId` and checks organization lifecycle status. **Platform admins do not bypass tenant checks.**
5. **Layer 5 — Permission Authorization**: Verifies that the verified platform role or resolved effective tenant role grants the required typed permission.
6. **Layer 6 — Resource Authorization**: Verifies the target record belongs to the authorized `organizationId` and satisfies ownership or assignment rules.
7. **Layer 7 — Business-State Authorization**: Enforces organization (`PROVISIONING`, `ACTIVE`, `SUSPENDED`, `ARCHIVED`), membership, invitation, and profile lifecycle rules.

---

## 2. Platform Role Definitions

| Role             | Persisted Model     | Portal                        | Scope                                                                                              |
| ---------------- | ------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------- |
| `PLATFORM_ADMIN` | `PlatformRoleGrant` | Pulse Control (`/platform/*`) | Platform-level gym provisioning, lifecycle management, onboarding invitations, platform operations |

**Platform isolation rule**: `PLATFORM_ADMIN` grants **platform permissions only**. A platform administrator without an active tenant `Membership` cannot access gym member directories, trainer records, or tenant-scoped operational endpoints (`404 NOT_FOUND`).

---

## 3. Tenant Role Definitions

| Role        | Persisted Model                            | Portal                            | Scope                                                                                                                                            |
| ----------- | ------------------------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `OWNER`     | `Membership`                               | Pulse Business (`/gym/:gymId/*`)  | Highest tenant authority: all `GYM_ADMIN` operational permissions plus ownership/admin governance (`tenant.owner.manage`, `tenant.admin.manage`) |
| `GYM_ADMIN` | `Membership`                               | Pulse Business (`/gym/:gymId/*`)  | Operational gym administrator: members, trainers, branches, leads, plans, attendance, finance, audit                                             |
| `TRAINER`   | `Membership` + `TrainerProfile`            | Pulse Coach (`/trainer/:gymId/*`) | Coaching scope only: own profile, schedules, workouts, and assigned/consented member progress                                                    |
| `MEMBER`    | `Membership` (+ optional `GymMember` link) | Pulse Active (`/member/:gymId/*`) | Self-service only: own profile, membership, attendance, bookings, workouts, progress, requests                                                   |

---

## 4. Platform Permission Matrix

Defined centrally in [`server/src/common/security/permissions.ts`](../server/src/common/security/permissions.ts).

| Permission                                                                                                                                                | `PLATFORM_ADMIN` | Tenant Roles (`OWNER` / `GYM_ADMIN` / `TRAINER` / `MEMBER`) | Enforcement Status                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------- |
| `platform.gym.read`                                                                                                                                       | Allowed          | Denied                                                      | Enforced (`GET /api/v1/platform/gyms`)                                    |
| `platform.gym.create`                                                                                                                                     | Allowed          | Denied                                                      | Enforced (`POST /api/v1/platform/gyms`)                                   |
| `platform.gym.manage`                                                                                                                                     | Allowed          | Denied                                                      | Enforced (`PATCH /api/v1/platform/gyms/:organizationId`)                  |
| `platform.gym.archive`                                                                                                                                    | Allowed          | Denied                                                      | Enforced (`DELETE /api/v1/platform/gyms/:organizationId`)                 |
| `platform.gym.invite`                                                                                                                                     | Allowed          | Denied                                                      | Enforced (`POST /api/v1/platform/gyms/:organizationId/invitation/resend`) |
| `platform.gym.suspend`, `platform.gym.reactivate`                                                                                                         | Allowed          | Denied                                                      | Reserved / lifecycle via `platform.gym.manage`                            |
| `platform.dashboard.read`, `platform.plan.*`, `platform.billing.*`, `platform.user.*`, `platform.support.*`, `platform.audit.read`, `platform.settings.*` | Allowed          | Denied                                                      | Declared for future phases                                                |

---

## 5. Tenant Permission Matrix

Defined centrally in [`server/src/common/security/permissions.ts`](../server/src/common/security/permissions.ts).

| Permission Group                                                                                                                     | `OWNER`                            | `GYM_ADMIN`                        | `TRAINER`                     | `MEMBER` |
| ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- | ---------------------------------- | ----------------------------- | -------- |
| `tenant.read`                                                                                                                        | Yes                                | Yes                                | Yes                           | Yes      |
| `tenant.manage`, `branch.*`, `staff.manage`                                                                                          | Yes                                | Yes                                | No                            | No       |
| `tenant.owner.manage`, `tenant.admin.manage`                                                                                         | Yes                                | **No**                             | No                            | No       |
| `member.read`, `member.manage`                                                                                                       | Yes                                | Yes                                | **No**                        | **No**   |
| `trainer.read`, `trainer.manage`, `trainer.assignment.*`                                                                             | Yes                                | Yes                                | No                            | No       |
| `lead.read`, `lead.manage`                                                                                                           | Yes                                | Yes                                | No                            | No       |
| `membership.read`, `membership.manage`                                                                                               | Yes                                | Yes                                | No                            | No       |
| `attendance.read`, `attendance.manage`                                                                                               | Yes                                | Yes                                | No                            | No       |
| `finance.read`, `finance.manage`                                                                                                     | Yes                                | Yes                                | No                            | No       |
| `report.read`, `audit.read`, `request.manage`, `notification.manage`                                                                 | Yes                                | Yes                                | No                            | No       |
| `schedule.read`, `schedule.manage`, `workout.read`, `workout.manage`, `progress.read`, `progress.write`                              | Yes (`schedule.*`, `workout.read`) | Yes (`schedule.*`, `workout.read`) | Yes (coaching/assigned scope) | No       |
| `trainer.self`                                                                                                                       | No                                 | No                                 | Yes                           | No       |
| `member.self`, `membership.self`, `attendance.self`, `finance.self`, `booking.self`, `workout.self`, `progress.self`, `request.self` | No                                 | No                                 | No                            | Yes      |
| `notification.read`, `notification.self`                                                                                             | `read`                             | `read`                             | Yes                           | Yes      |

> Permissions for unimplemented domain modules (billing, attendance, workouts, assignments, etc.) are typed and mapped centrally but do not expose active routes until their respective domain phases.

---

## 6. Organization & Account Lifecycle Access Rules

| State                                 | Behavior                                                                                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Organization.status = ACTIVE`        | Normal tenant access for active memberships                                                                                                                        |
| `Organization.status = PROVISIONING`  | Accessible for setup acceptance; operational mutations require active gym state where applicable                                                                   |
| `Organization.status = SUSPENDED`     | Operational tenant routes reject active members with `403 ORGANIZATION_SUSPENDED`; non-members receive `404 NOT_FOUND`; member/trainer mutations blocked           |
| `Organization.status = ARCHIVED`      | Terminal state: pending gym invitations revoked, active memberships deactivated; returns `404 NOT_FOUND` on tenant routes and `409 GYM_ARCHIVED` on platform edits |
| `Membership.status = DEACTIVATED`     | Denied (`404 NOT_FOUND` on tenant routes; excluded from `UserContext.memberships`)                                                                                 |
| `User.isActive = false`               | Login and active session checks fail immediately (`401 UNAUTHENTICATED` / `401 INVALID_CREDENTIALS`)                                                               |
| `TrainerProfile.status = DEACTIVATED` | Synchronized with trainer `Membership.status = DEACTIVATED`                                                                                                        |

---

## 7. Multiple-Role Resolution Policy

A user may hold memberships across multiple organizations and multiple roles within the same organization (`@@unique([organizationId, userId, role])`).

- **Cross-organization**: Memberships in Gym A never authorize access to Gym B.
- **Same-organization multi-role resolution**:
  1. Clients may select an active portal role via `X-Tenant-Role`.
  2. The server verifies the user actually holds an `ACTIVE` membership for `(organizationId, X-Tenant-Role)`. An ungranted role returns `403 TENANT_ACCESS_DENIED`.
  3. Permissions are evaluated strictly against that single resolved `effectiveRole` — unrelated roles (e.g. `GYM_ADMIN` + `TRAINER`) are **never combined**.
  4. When `X-Tenant-Role` is omitted and the user holds multiple active roles in the same organization, `requireTenantAccess()` selects the **least-privileged** role (`MEMBER < TRAINER < GYM_ADMIN < OWNER`) to prevent accidental privilege escalation.

---

## 8. Resource Ownership, Trainer Assignment & Member Self-Access

- **Tenant scoping**: Repository reads and updates scope by `organizationId` (using compound keys such as `organizationId_id` on updates).
- **Member self-service (`requireMemberOwnership` in `Member_module/policy.ts`)**: Resolves `GymMember` strictly from `(organizationId, userId: actorUserId)`. Client-supplied member IDs are never trusted as proof of ownership. Future self-service endpoints must live under `/api/v1/organizations/:organizationId/me/*`.
- **Trainer ownership (`requireTrainerOwnership` in `Trainer_module/policy.ts`)**: Resolves `TrainerProfile` strictly from `(organizationId, membershipId: actorMembershipId)`.
- **Trainer assignment (`requireTrainerAssignment` in `Trainer_module/policy.ts`)**: Currently **fails closed** (`403 RESOURCE_ACCESS_DENIED`) because the `TrainerAssignment` model is deferred to Phase 05. Future assignment checks must verify trainer identity, matching `organizationId`, active assignment status, `[effectiveFrom, effectiveTo]` window, and consent conditions.

---

## 9. Session Lifecycle, Rotation & Abuse Protection

1. **Access token**: Short-lived (`15m`) HS256 JWT containing `{ sub, sid, iss, aud, iat, exp }`. Verified via `timingSafeEqual`, explicit `alg === "HS256"`, `typ === "JWT"`, `iss`, `aud`, and active `RefreshSession` lookup.
2. **Refresh token**: 48-byte CSPRNG opaque token stored only as an HMAC-SHA256 hash (`tokenHash`) in `RefreshSession` and delivered via `HttpOnly; SameSite=Lax; Path=/api/v1/auth` (`; Secure` in production).
3. **Transaction-safe rotation & concurrent retry strategy**:
   - `POST /api/v1/auth/refresh` atomically creates a new `RefreshSession` and updates the prior row (`revokedAt = now`, `replacedById = nextSession.id`) inside a transaction.
   - **Concurrency grace window (`10s`)**: Simultaneous refresh retries within 10 seconds of rotation against an active replacement session return an access token bound to the active replacement without overwriting the rotated cookie or invalidating the session.
   - **Reuse detection**: Presenting a revoked refresh token with `replacedById === null` or outside the 10-second grace window revokes **all** active `RefreshSession` rows for that user, logs `REFRESH_TOKEN_REUSE`, and returns `401 SESSION_REVOKED`.
4. **Logout**: Revokes the session (and any immediate `replacedById` successor) and clears the cookie with `204`.
5. **CSRF Origin defense**: Cookie-authenticated `/api/v1/auth/refresh` and `/api/v1/auth/logout` reject cross-origin `Origin` headers outside `CLIENT_ORIGIN` (`403 ACCESS_DENIED`).
6. **Rate limiting**: `createAuthRateLimiters()` protects `/auth/login`, `/auth/register`, `/auth/refresh`, and `/gym-invitations/accept` with `429 RATE_LIMIT_EXCEEDED` and `Retry-After` headers. Express `trust proxy` defaults to `false` (configurable via `TRUST_PROXY`). For multi-instance deployments, replace the in-memory store with a shared Redis-backed store.

---

## 10. Middleware Usage

```typescript
// Platform endpoint
router.post(
  "/",
  requireDatabase(MSG),
  requireUser(),
  requirePlatformAdmin(),
  requirePlatformPermission("platform.gym.create"),
  validateRequest(createGymSchema),
  createGym,
);

// Tenant endpoint
router.post(
  "/:organizationId/members",
  requireDatabase(MSG),
  requireUser(),
  requireTenantAccess(),
  requireTenantPermission("member.manage"),
  validateRequest(createMemberSchema),
  createMember,
);
```

---

## 11. API Error Conventions

| Condition                                      | HTTP Status | Error Code                                                    |
| ---------------------------------------------- | ----------- | ------------------------------------------------------------- |
| Missing/invalid/expired JWT or revoked session | `401`       | `UNAUTHENTICATED`, `SESSION_EXPIRED`, `SESSION_REVOKED`       |
| Platform access/permission denied              | `403`       | `PLATFORM_ACCESS_REQUIRED`, `PLATFORM_PERMISSION_DENIED`      |
| Tenant permission/role/resource denied         | `403`       | `FORBIDDEN`, `TENANT_ACCESS_DENIED`, `RESOURCE_ACCESS_DENIED` |
| Suspended gym organization                     | `403`       | `ORGANIZATION_SUSPENDED`                                      |
| Non-member or cross-tenant resource lookup     | `404`       | `NOT_FOUND` (non-disclosing)                                  |
| Rate limit exceeded                            | `429`       | `RATE_LIMIT_EXCEEDED`                                         |
| Database not configured                        | `503`       | `DATABASE_UNAVAILABLE`                                        |

---

## 12. Authorization Test Coverage & Known Limitations

- **Verified by automated tests** (`server/src/rbac.security.test.ts`, `architecture.regression.test.ts`, `app.test.ts`, `User_module/auth/service.test.ts`): HS256 JWT validation, `alg=none` rejection, refresh rotation/grace/replay revocation, logout revocation, disabled user rejection, rate limiting, CSRF origin rejection, `PLATFORM_ADMIN` tenant bypass removal, two-tenant isolation, multi-role isolation via `X-Tenant-Role`, `OWNER` vs `GYM_ADMIN` distinction, suspended/inactive lifecycle denials, and fail-closed resource policy stubs.
- **Known limitations / deferred items**:
  1. `TEST_DATABASE_URL` is not configured in the local `.env`, so live PostgreSQL tests in `database.integration.test.ts` remain skipped locally until a test DB is supplied.
  2. Public gym self-registration (`POST /api/v1/auth/register`) remains enabled by default for backward compatibility with existing tests and UI (`ALLOW_PUBLIC_GYM_REGISTRATION=false` disables it).
  3. In-memory rate limiting is single-instance only; multi-instance production requires Redis or equivalent shared store.
  4. `TrainerAssignment`, `BranchGrant`, MFA for `PLATFORM_ADMIN`, and member self-service endpoints are deferred to subsequent roadmap phases.
