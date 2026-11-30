# PULSE — MasterAdmin Module (`Pulse Control`)

## 1. Purpose & Responsibility

`MasterAdmin_module` (`Pulse/server/src/modules/MasterAdmin_module/`) is the dedicated backend portal module for **Pulse Control** (`PLATFORM_ADMIN`).

It provides:

- Unified platform API composition under `/api/v1/platform/*`.
- Authenticated Master Admin context resolution (`GET /api/v1/platform/me`).
- Platform permission enforcement and delegation facades for gym lifecycle workflows without duplicating domain logic or persistence.

---

## 2. Module Structure

```text
Pulse/server/src/modules/MasterAdmin_module/
├── index.ts       # Public module API (router, service functions, policies, DTO types)
├── route.ts       # Express router mounted at /api/v1/platform in app.ts
├── controller.ts  # Named async HTTP handler with explicit try/catch -> next(error)
├── service.ts     # Master Admin context resolution & delegating orchestration helpers
├── policy.ts      # Platform role/permission assertion and capability derivation
├── schema.ts      # Request validation schemas
├── types.ts       # MasterAdminContextDto & MasterAdminCapabilities
└── tests/
    ├── masterAdmin.service.test.ts
    └── masterAdmin.integration.test.ts
```

_`repository.ts` is intentionally omitted because `MasterAdmin_module` owns no separate Prisma tables in Phase 03.0._

---

## 3. API Surface & Route Composition

`Pulse/server/src/app.ts` mounts `createMasterAdminRoutes(database)` at `/api/v1/platform` (with `Cache-Control: no-store`).

| Method & Path                            | Owner                | Middleware / Permission                                          | Purpose                                                                      |
| ---------------------------------------- | -------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `GET /api/v1/platform/me`                | `MasterAdmin_module` | `requireUser`, `requirePlatformAdmin`, `platform.dashboard.read` | Returns verified Master Admin profile, roles, permissions, and capabilities  |
| `/*` under `/api/v1/platform/gyms`       | `Gym_module`         | `createPlatformGymRoutes(database)`                              | Gym listing, provisioning, editing, suspending, archiving, invitation resend |
| `/*` under `/api/v1/platform/audit-logs` | `Audit_module`       | `createPlatformAuditRoutes(database)`                            | Platform audit filter options, list, detail                                  |
| `GET /api/v1/platform/cache/metrics`     | `common/cache`       | `createPlatformCacheRoutes(database)`                            | Redis readiness & cache metrics snapshot                                     |

### `GET /api/v1/platform/me` Response Shape

```json
{
  "success": true,
  "message": "Master admin context retrieved successfully.",
  "data": {
    "id": "uuid",
    "displayName": "First Last",
    "firstName": "First",
    "lastName": "Last",
    "email": "master@example.com",
    "isActive": true,
    "role": "PLATFORM_ADMIN",
    "roles": ["PLATFORM_ADMIN"],
    "permissions": ["platform.audit.read", "platform.dashboard.read", "..."],
    "capabilities": {
      "canManageGyms": true,
      "canInviteGyms": true,
      "canArchiveGyms": true,
      "canReadAuditLogs": true,
      "canReadCacheMetrics": true
    }
  }
}
```

- Passwords, hashes, and internal session tokens are never returned.
- Client-supplied headers (e.g., `X-Role`, `X-Tenant-Role`) are ignored; grants are always verified from `PlatformRoleGrant` in PostgreSQL via `requiredUserContext` + `requirePlatformAdmin`.

---

## 4. Delegated Workflows & Tenant Isolation

- `MasterAdmin_module` exports delegating service helpers (`listManagedGyms`, `provisionManagedGym`, `updateManagedGym`, `archiveManagedGym`, `resendManagedGymInvitation`) that enforce `assertPlatformPermission` and call `Gym_module`.
- Gym provisioning, transaction management, `AuditLog` writes, and Redis cache invalidation stay inside `Gym_module` and `Audit_module`.
- **Tenant isolation:** Holding `PLATFORM_ADMIN` grants access ONLY to `/api/v1/platform/*`. Requests by a `PLATFORM_ADMIN` to `/api/v1/organizations/:organizationId/*` without an active `OrganizationMembership` fail closed with `404 NOT_FOUND`.

---

## 5. Frontend Integration

- `Pulse/client/src/portals/platform/api/masterAdminApi.ts` fetches `GET /api/v1/platform/me` via `authenticatedFetch`.
- `Pulse/client/src/lib/queryClient.ts` defines `queryKeys.masterAdminContext(userId)` so cached context is scoped by authenticated user ID.
- `Pulse/client/src/App.tsx` queries `GET /api/v1/platform/me` when Pulse Control is active, enforces server `403` denial, and renders the verified Master Admin identity in the existing workspace topbar without altering layout or UI design.

---

## 6. Current Limitations & Future Phase Hooks

- Only `PLATFORM_ADMIN` exists in `PlatformRole`; fine-grained platform sub-roles are deferred.
- Deferred platform domains reserved for future phases: `PlatformPlan_module`, `PlatformSubscription_module`, `PlatformBilling_module`, platform-wide analytics aggregations, and platform global settings management.
