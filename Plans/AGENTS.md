# AGENTS.md — PULSE Engineering Guidelines

When working in this repository (`../Pulse/`), follow these permanent engineering rules.

## Backend Standards (`../Pulse/server/`)

Read and adhere to [`BACKEND_STANDARDS.md`](./BACKEND_STANDARDS.md), [`MODULE_ARCHITECTURE.md`](./MODULE_ARCHITECTURE.md), [`MASTER_ADMIN.md`](./MASTER_ADMIN.md), [`RBAC.md`](./RBAC.md), [`AUDIT_LOGGING.md`](./AUDIT_LOGGING.md), and [`CACHING_STRATEGY.md`](./CACHING_STRATEGY.md) for all backend changes and new modules.

Specifically:

1. **Modular Express architecture**: Place every portal or business domain in `server/src/modules/<Domain>_module/` with `route.ts`, `controller.ts`, `service.ts`, `schema.ts`, `types.ts`, `index.ts`, plus `repository.ts` (when the module owns database tables) and `policy.ts` (when needed). Import cross-module APIs strictly through `<Module>_module/index.ts` and preserve acyclic module boundaries (`MasterAdmin_module` -> domain modules, never the reverse).
2. **Explicit controller-level try/catch**: Every async controller handler must be a named exported function returning `Promise<void>` with an explicit `try/catch` block forwarding exceptions via `next(error)`. Send at most one response per handler.
3. **Strict layer separation**:
   - `route.ts`: middleware wiring (`attachDatabase`, `requireDatabase`, `requireUser`, `requirePlatformAdmin`, `requirePlatformPermission`, `requireTenantAccess`, `requireTenantPermission`, `validateRequest`) and endpoint registration only.
   - `controller.ts`: extract validated params/body/query, actor, and DB context; call service; send HTTP response. No raw Prisma queries, transactions, or business logic.
   - `service.ts`: business rules, lifecycle transitions, transaction orchestration, post-commit cache invalidation, and audit record creation. No Express `Request`/`Response` access.
   - `repository.ts`: all Prisma database operations, scoped by `organizationId` for tenant-owned models.
4. **Centralized error handling**: Throw `AppError` (`server/src/errors/AppError.ts`) and let `errorHandler` (`server/src/middlewares/errorHandler.ts`) map errors to safe JSON responses without leaking secrets or stack traces.
5. **Strict TypeScript**: Preserve `strict: true`, `noUncheckedIndexedAccess: true`, `@typescript-eslint/no-explicit-any`, and `@typescript-eslint/consistent-type-imports`.
6. **Request validation**: Validate params, query, and body in `schema.ts` via `validateRequest` middleware (`server/src/middlewares/validateRequest.ts`), picking allowed fields explicitly to prevent mass assignment.
7. **Tenant isolation & server-side RBAC**: Derive actor, session, and tenant authorization server-side using `User_module/policy.ts`, `common/security/permissions.ts`, and compound tenant-scoped queries. Never allow `PLATFORM_ADMIN` to bypass tenant permissions, never silently combine unrelated tenant roles, and never trust a raw client-supplied ID or role parameter.
8. **Session & abuse protection**: Preserve HS256 JWT verification, transaction-safe refresh-token rotation with reuse detection, origin checks on cookie endpoints, auth rate limiting, and non-sensitive `securityLogger` events.
9. **Centralized audit logging**: Every future business module must define auditable operations in `Audit_module/constants.ts`, capture `RequestAuditContext` in controllers, and persist sanitized `recordAuditEvent(tx, ...)` entries inside the same PostgreSQL transaction as critical mutations.
10. **Service-layer Redis caching & performance**: Cache non-sensitive business read models strictly inside `service.ts` via `server/src/common/cache/` using `v2` non-reusable UUID namespace generations (`SET NX EX`), authorization `scope` key segments, stampede protection, circuit-breaking, pending-invalidation recovery, explicit `select` projections, graceful PostgreSQL fallback, and strictly post-commit invalidation registered in `CACHE_INVALIDATION_MATRIX`. Never cache credentials, tokens, sessions, RBAC/entitlement decisions, financial/medical/attendance data, or audit logs, and never invoke `KEYS`/`FLUSHALL`/`FLUSHDB` in request handlers. Clear client React Query cache (`client/src/lib/queryClient.ts`) on logout, session expiry, and user switches.
11. **Consistent API contracts**: Preserve existing `{ data }` and `{ error: { code, message } }` response shapes consumed by `client/` and tests; never return a body with HTTP `204`.
12. **Minimal architectural complexity**: Prefer explicit, readable sequential code over generic factories, clever wrappers, or unnecessary abstractions.
13. **Regression testing & verification**: Add unit/integration tests for auth, RBAC, tenant isolation, validation, caching/invalidation/fallback, and audit persistence. Verify with `npm run ci` (`format:check`, `lint`, `typecheck`, `test`, `build`).
14. **Git & Push Discipline**: Never run `git push` automatically; only manual pushes by the user are allowed. Work from a non-`main` branch (such as `dev` or a feature branch), resolve any conflicts against `main`, and merge into `main` via Pull Request after review and CI checks pass.
