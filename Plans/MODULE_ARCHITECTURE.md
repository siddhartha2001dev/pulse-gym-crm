# PULSE — Modular Monolith Architecture

## 1. Architectural Pattern

PULSE is implemented as a **single Express.js + TypeScript modular monolith** backed by a shared **PostgreSQL + Prisma ORM** database and shared **Redis** cache infrastructure.

- **Do not split into microservices.** Modules communicate strictly via TypeScript public interfaces (`<Module>_module/index.ts`) within the same process.
- **Database integrity:** PostgreSQL remains the authoritative source of truth across all modules.
- **No premature scaffolding:** Future modules (`SuperAdmin_module`, `PlatformPlan_module`, `PlatformBilling_module`, etc.) are added only in their designated implementation phases.

---

## 2. Portal Modules vs. Domain Modules

PULSE distinguishes between **portal orchestration modules** (which bind a portal's cross-cutting workflows and identity/navigation context) and **domain modules** (which own business rules and persistence for a core entity).

| Category   | Module               | Portal / Domain Scope                                         | Persistence Owned                               |
| ---------- | -------------------- | ------------------------------------------------------------- | ----------------------------------------------- |
| **Portal** | `MasterAdmin_module` | **Pulse Control** (`PLATFORM_ADMIN`): `/api/v1/platform/*`    | None directly (orchestrates domain modules)     |
| **Domain** | `User_module`        | Auth, sessions, credentials, `User`, RBAC policies            | `User`, `RefreshSession`, `PlatformRoleGrant`   |
| **Domain** | `Gym_module`         | `Organization` lifecycle, tenant provisioning, invitations    | `Organization`, `GymProvisioningInvitation`     |
| **Domain** | `Audit_module`       | Append-only security & activity audit logs + platform queries | `AuditLog`                                      |
| **Domain** | `Member_module`      | Gym member management, member invites, self-service           | `MemberProfile`, member `WorkspaceInvitation`   |
| **Domain** | `Trainer_module`     | Gym trainer management & invitations                          | `TrainerProfile`, trainer `WorkspaceInvitation` |

_(Shared cross-cutting infrastructure lives under `server/src/common/`, `server/src/infrastructure/`, `server/src/middlewares/`, `server/src/config/`, `server/src/db/`, and `server/src/errors/`.)_

---

## 3. Public Module Interfaces & Dependency Direction

Cross-module dependencies MUST remain **strictly acyclic** and import from `<Module>_module/index.ts` public entrypoints rather than internal `repository.ts` or private helper files.

```text
app.ts
 ├── /api/v1/auth            ──▶ User_module
 ├── /api/v1/platform        ──▶ MasterAdmin_module
 │                                 ├── /me          ──▶ MasterAdmin_module (uses User_module)
 │                                 ├── /gyms        ──▶ Gym_module
 │                                 ├── /audit-logs  ──▶ Audit_module
 │                                 └── /cache       ──▶ common/cache
 ├── /api/v1/gym-invitations ──▶ Gym_module
 └── /api/v1/organizations/:organizationId
       ├── /members          ──▶ Member_module
       └── /trainers         ──▶ Trainer_module
```

### Mandatory Boundary Rules

1. **Top-down composition:** `MasterAdmin_module` may consume public exports from `User_module`, `Gym_module`, `Audit_module`, and `common/cache`.
2. **Never import upward:** `User_module`, `Gym_module`, `Audit_module`, `Member_module`, `Trainer_module`, and `common/*` MUST NOT import `MasterAdmin_module`.
3. **No tenant contamination in platform layer:** `MasterAdmin_module` MUST NOT import `Member_module` or `Trainer_module` or expose cross-tenant member/trainer shortcuts.
4. **No duplicate business logic or Prisma queries:** Domain rules (e.g., slug allocation, gym archival transactions, invitation re-issuance, audit filtering, cache invalidation) stay in their owning domain module.
5. **Single route registration point:** Platform endpoints are mounted strictly once via `createMasterAdminRoutes(database)` in `app.ts`.

---

## 4. Standard Module Layout & Layer Separation

Each backend module uses explicit layered execution:

```text
Route ─▶ Middleware ─▶ Controller ─▶ Service ─▶ Repository ─▶ PostgreSQL (Prisma)
```

- `index.ts` — public barrel exporting routers, service operations, policies, and DTO/input types.
- `route.ts` — Express `Router` wiring `attachDatabase`, `requireDatabase`, auth/RBAC middleware, `validateRequest`, and named controllers.
- `schema.ts` — request `params`, `query`, and `body` validators.
- `controller.ts` — named `async` Express handlers with explicit `try/catch` forwarding errors to `next(error)`. Zero raw Prisma or Redis commands.
- `policy.ts` — authentication/RBAC assertions and ownership rules.
- `service.ts` — business/orchestration logic, transactions, audit events, and `cacheService` calls.
- `repository.ts` — Prisma queries (omitted in `MasterAdmin_module` until independently owned tables exist).
- `types.ts` — module DTOs and service types.
- `tests/` — unit and integration tests for the module.
