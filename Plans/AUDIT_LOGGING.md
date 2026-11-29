# PULSE — Centralized Audit Logging & Activity Tracking Architecture

This document defines the Phase 02 centralized audit logging standard for PULSE Gym CRM. Every existing and future business module must use `Audit_module` rather than creating independent audit or activity tables.

---

## 1. Architecture Overview

```text
Route
  → Authentication (requireUser)
  → RBAC (requirePlatformAdmin / requirePlatformPermission / requireTenantAccess / requireTenantPermission)
  → Request validation (validateRequest)
  → Controller (explicit try/catch + next(error))
  → Service
      → PostgreSQL transaction ($transaction)
          → Business repository mutation
          → auditService.recordAuditEvent(tx, ...)
      → Commit transaction
      → (Future Phase 02.5: invalidate affected Redis cache)
  → API response
```

- **Module path**: `server/src/modules/Audit_module/` (`route.ts`, `controller.ts`, `service.ts`, `repository.ts`, `schema.ts`, `policy.ts`, `types.ts`, `constants.ts`, `sanitize.ts`, `index.ts`, `tests/`).
- **Redis independence**: Audit logs are durable PostgreSQL records (`AuditLog`) and never depend on Redis or any cache layer.

---

## 2. Platform vs. Tenant Scopes

| Scope      | Meaning                                                                            | Visibility                                                               | Organization Constraint                                                                                                                 |
| ---------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `PLATFORM` | Platform administration, gym provisioning/lifecycle, platform security/auth events | Master Admin (`PLATFORM_ADMIN` + `platform.audit.read`)                  | `organizationId` is optional (set when referencing an affected gym without exposing tenant-private operational records)                 |
| `TENANT`   | Gym operational mutations (members, trainers, workspace invitations, gym logins)   | Gym Super Admin (`audit.read` within that `organizationId`; UI deferred) | `organizationId` is **mandatory** (enforced by service validation AND PostgreSQL `CHECK` constraint `AuditLog_tenant_requires_org_chk`) |

- Master Admins **cannot** view `TENANT`-scoped audit records through platform endpoints or by direct ID manipulation (`findPlatformAuditLogById` enforces `scope = "PLATFORM"`).
- Legacy `Activity` records created by `Member_module` and `Trainer_module` remain preserved alongside `AuditLog`.

---

## 3. Database Model (`AuditLog`)

Defined in [`server/prisma/schema.prisma`](../server/prisma/schema.prisma) and applied via non-destructive migration [`20261129221500_audit_logs_foundation`](../server/prisma/migrations/20261129221500_audit_logs_foundation/migration.sql):

- **Enums**: `AuditScope` (`PLATFORM`, `TENANT`), `AuditOutcome` (`SUCCESS`, `FAILURE`, `DENIED`), `AuditSeverity` (`INFO`, `WARNING`, `CRITICAL`).
- **Key fields**: `id`, `scope`, `organizationId`, `actorUserId`, `actorRole`, `actorDisplayName`, `action`, `resourceType`, `resourceId`, `resourceLabel`, `description`, `previousValue` (JSONB), `newValue` (JSONB), `metadata` (JSONB), `outcome`, `severity`, `requestId`, `ipAddress`, `userAgent`, `createdAt` (UTC).
- **Indexes**: `(scope, createdAt)`, `(organizationId, createdAt)`, `(actorUserId, createdAt)`, `(action, createdAt)`, `(resourceType, resourceId, createdAt)`.
- **Non-cascading integrity**: `Organization` and `User` foreign keys use `ON DELETE SET NULL`, so deactivating or deleting an actor/organization never erases historical audit records.
- **Append-only**: `Audit_module/repository.ts` exposes only `create` and scoped read queries (no `update` or `delete` operations). Application-level append-only behavior does not claim cryptographic tamper-proofing; privileged database maintenance access must be restricted separately.

---

## 4. Audit Event Registry & Severities

Defined in [`server/src/modules/Audit_module/constants.ts`](../server/src/modules/Audit_module/constants.ts):

| Category                 | Implemented Actions                                                                                                                                                                                            | Default Severity |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Authentication           | `AUTH_LOGIN_SUCCESS` (`INFO`), `AUTH_LOGIN_FAILED` (`WARNING`), `AUTH_LOGOUT` (`INFO`), `AUTH_SESSION_REVOKED` (`WARNING`), `AUTH_REFRESH_TOKEN_REUSE_DETECTED` (`CRITICAL`), `AUTH_ACCESS_DENIED` (`WARNING`) | Per event        |
| Gym management           | `GYM_CREATED` (`INFO`), `GYM_UPDATED` (`INFO`), `GYM_SUSPENDED` (`WARNING`), `GYM_REACTIVATED` (`INFO`), `GYM_ARCHIVED` (`CRITICAL`)                                                                           | Per event        |
| Invitations              | `GYM_ADMIN_INVITED` (`INFO`), `INVITATION_CREATED` (`INFO`), `INVITATION_RESENT` (`INFO`), `INVITATION_ACCEPTED` (`INFO`), `INVITATION_REVOKED` (`WARNING`), `INVITATION_EXPIRED` (`INFO`)                     | Per event        |
| Member management        | `MEMBER_CREATED` (`INFO`), `MEMBER_UPDATED` (`INFO`), `MEMBER_DEACTIVATED` (`WARNING`), `MEMBER_REACTIVATED` (`INFO`)                                                                                          | Per event        |
| Trainer management       | `TRAINER_INVITED` (`INFO`), `TRAINER_UPDATED` (`INFO`), `TRAINER_DEACTIVATED` (`WARNING`), `TRAINER_REACTIVATED` (`INFO`)                                                                                      | Per event        |
| Authorization (reserved) | `ROLE_GRANTED` (`WARNING`), `ROLE_REVOKED` (`WARNING`), `PERMISSION_CHANGED` (`WARNING`), `ACCOUNT_DISABLED` (`CRITICAL`), `ACCOUNT_ENABLED` (`INFO`)                                                          | Per event        |

Reserved future category prefixes: `PLATFORM_PLAN`, `PLATFORM_BILLING`, `MEMBERSHIP`, `PAYMENT`, `ATTENDANCE`, `BOOKING`, `WORKOUT`, `PROGRESS`, `SUPPORT`, `SETTINGS`.

---

## 5. Transaction Strategy vs. Best-Effort Security Logging

- **Mandatory atomic mutations (`recordAuditEvent(tx, ...)`)**: Gym provisioning, gym updates/suspensions/reactivations/archiving, invitation creation/resend/acceptance, member creation/updates/deactivation, and trainer invitations/updates/deactivation execute inside `database.$transaction(...)`. If audit persistence fails, the entire transaction rolls back.
- **Best-effort security events (`recordBestEffortSecurityAudit(database, ...)`)**: Failed logins, denied sign-ins, logout revocations, and refresh-token reuse detections execute outside rolled-back/rejected operations. Logging failures are caught and logged server-side without breaking the original auth response, and an in-memory per-IP/action flood guard (`15` events / `60s`) prevents database flooding from repeated failed auth requests.

---

## 6. Sensitive Data Sanitization

Handled by [`server/src/modules/Audit_module/sanitize.ts`](../server/src/modules/Audit_module/sanitize.ts):

- Use `pickAllowedAuditFields(source, allowedKeys)` to explicitly allowlist changed fields for `previousValue` / `newValue`.
- `sanitizeAuditPayload` recursively removes keys matching `password`, `passhash`, `token`, `secret`, `cookie`, `authorization`, `apikey`, `credential`, `privatekey`, `connectionstring`, `databaseurl`, `cardnumber`, `cvv`, `pan`, `medical`, `injury`, `diagnosis`, `inviteurl`.
- Redacts `Bearer ...` and `postgresql://...` strings, limits nesting depth (`5`), array length (`50`), keys (`50`), string length (`500`), and JSON byte sizes (`8 KB` for snapshots, `4 KB` for metadata).

---

## 7. Master Admin REST APIs

Mounted at `/api/v1/platform/audit-logs` and protected by `requireDatabase`, `requireUser`, `requirePlatformAdmin`, and `requirePlatformPermission("platform.audit.read")`:

- `GET /api/v1/platform/audit-logs/filter-options` — Returns actions, resource types, outcomes, severities, and organizations.
- `GET /api/v1/platform/audit-logs` — Paginated list (`page`, `limit` 1..100 default 20, `search`, `action`, `actorUserId`, `organizationId`, `resourceType`, `outcome`, `severity`, `startDate`, `endDate`, `sortOrder`). Sorted deterministically by `(createdAt, id)`.
- `GET /api/v1/platform/audit-logs/:auditLogId` — Platform-scoped detail view with sanitized `previousValue`, `newValue`, `metadata`, and `requestId`. Returns `404 AUDIT_LOG_NOT_FOUND` for missing or `TENANT`-scoped IDs.

For large historical tables in future phases, cursor-based pagination `(createdAt, id)` is recommended alongside bounded retention/archival jobs (only when approved).

---

## 8. Integration Contract for Future Modules

Every future PULSE business module must:

1. Define its auditable operations and add typed actions in `Audit_module/constants.ts`.
2. Capture `RequestAuditContext` (`extractRequestAuditContext(req)`) in the controller and pass it to the service.
3. Call `recordAuditEvent(tx, ...)` inside the same `database.$transaction` as critical business writes using `pickAllowedAuditFields` for `previousValue`/`newValue`.
4. Never expose a public endpoint accepting arbitrary client-submitted audit records.
5. Add unit/integration tests covering record creation, transaction rollback, sanitization, and RBAC isolation.
