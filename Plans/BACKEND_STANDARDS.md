# PULSE — Backend Architecture & Coding Standards

This document defines the mandatory engineering standards for the PULSE Gym CRM backend (`server/`). Every existing and future domain module must follow these conventions.

## 1. Modular Architecture

All business domains live under `server/src/modules/<Domain>_module/`:

```text
server/src/modules/<Domain>_module/
├── route.ts        # Express router, auth/RBAC middleware, validation, controller registration
├── controller.ts   # Thin HTTP translation with explicit try/catch and next(error)
├── service.ts      # Business logic, lifecycle transitions, transaction orchestration
├── repository.ts   # Scoped Prisma database queries only
├── schema.ts       # Request/input parsers and validateRequest schemas
├── policy.ts       # Module authorization rules/policies (when needed)
├── types.ts        # Module-owned TypeScript DTOs and domain types
└── index.ts        # Public module exports
```

Cross-cutting infrastructure lives under:

- `server/src/app.ts` — Express initialization, `trust proxy`, CORS, JSON parsing, module router composition, health check, 404 handler, and centralized error middleware.
- `server/src/common/security/permissions.ts` — Centralized typed platform and tenant permission registries.
- `server/src/common/security/securityLogger.ts` — Structured non-sensitive security event logger.
- `server/src/errors/AppError.ts` — Typed application error class (`message`, `statusCode`, `code`, optional `details`).
- `server/src/middlewares/databaseContext.ts` — Request database injection (`attachDatabase`, `requireDatabase`, `getRequiredDatabase`).
- `server/src/middlewares/validateRequest.ts` — Request validation middleware (`validateRequest`, `getValidatedParams`, `getValidatedQuery`, `getValidatedBody`).
- `server/src/middlewares/requestContext.ts` — Correlation ID (`requestId`) and safe request audit metadata extraction.
- `server/src/middlewares/rateLimiter.ts` — Configurable auth/invitation rate limiting.
- `server/src/middlewares/csrfOriginCheck.ts` — Trusted origin check for cookie-authenticated endpoints.
- `server/src/middlewares/errorHandler.ts` — `notFoundHandler` and centralized `errorHandler`.
- `server/src/utils/validation.ts` — Shared low-level input normalization and format checks.

Do not create empty placeholder files; add `policy.ts` or helper files only when responsibilities justify them, and omit `repository.ts` when a portal orchestration module (such as `MasterAdmin_module`) delegates persistence to owning domain modules. See [`MODULE_ARCHITECTURE.md`](./MODULE_ARCHITECTURE.md) for portal-vs-domain boundaries and acyclic dependency rules.

## 2. Route Layer Standard

Route files must remain declarative and contain only:

- Express `Router()` initialization
- `attachDatabase(database)` and `requireDatabase(...)`
- Authentication and RBAC middleware (`requireUser()`, `requirePlatformAdmin()`, `requireTenantAccess()`, `requirePermission(...)`)
- Validation middleware (`validateRequest(...)`)
- Controller handler registration

Example:

```typescript
router.post(
  "/:organizationId/members",
  ...requireMemberTenant,
  requirePermission("member.manage"),
  validateRequest(createMemberSchema),
  createMember,
);
```

Never mount router-wide auth or database checks on shared path prefixes (such as `/api/v1/organizations`) that would intercept sibling module routers. Scope shared prefix routers per-route or mount them on distinct paths.

## 3. Controller Standard

Controllers must be named exported async functions (no generic controller factories or higher-order wrappers) returning `Promise<void>`:

```typescript
export const createResource = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated request parameters and body
    const { organizationId } = getValidatedParams<ResourceParams>(req);
    const requestData = getValidatedBody<CreateResourceInput>(req);

    // 2. Obtain authenticated actor and database context
    const actor = getAuthenticatedActor(req);
    const database = getRequiredDatabase(req);

    // 3. Execute business operation
    const resource = await resourceService.createResource(
      database,
      organizationId,
      actor.user.id,
      requestData,
    );

    // 4. Return success response
    res.status(201).json({ data: resource });
  } catch (error) {
    // 5. Forward error to centralized middleware
    next(error);
  }
};
```

Rules:

- Every async handler must have an explicit `try/catch` forwarding errors via `next(error)`.
- Every handler must send at most one HTTP response (`res.status(...).json(...)` or `res.status(204).end()`).
- Never use raw Prisma queries, database transactions, or complex business logic in controllers.
- Never return Express `Response` objects when the declared return type is `Promise<void>`.
- Never swallow errors or leak internal exceptions/stack traces to clients.

## 4. Service Layer Standard

Services own business rules and orchestration:

- Business rule validation and lifecycle/status transitions
- Resource existence and duplicate checks
- Authorized resource operations
- Database transaction orchestration (`database.$transaction(...)`)
- Coordination across repositories and audit (`Activity`) creation
- Throwing typed `AppError` exceptions

Services must never access Express `Request` or `Response` objects, return HTTP responses, or add redundant try/catch blocks that merely rethrow the same error.

## 5. Repository Layer Standard

Repositories own all Prisma model queries:

- Create, read, update, archive/delete, pagination, and filtering
- Accepting `PrismaClient | Prisma.TransactionClient` so functions compose cleanly inside transactions
- Enforcing `organizationId` scoping on every tenant-owned query (e.g., compound `where: { organizationId_id: { organizationId, id } }` on updates/reads)

Never trust a raw client-provided resource ID without organization scoping.

## 6. Centralized Error Handling

Throw `AppError` for predictable domain, validation, auth, and conflict errors:

```typescript
throw new AppError("Member not found.", 404, "MEMBER_NOT_FOUND");
```

`errorHandler` (registered last in `app.ts`) handles:

- `AppError` (and legacy `UserError` subclasses)
- Malformed JSON `SyntaxError` (400 `INVALID_INPUT`)
- Known Prisma errors (`P2002` -> 409 `CONFLICT`, `P2025` -> 404 `NOT_FOUND`, `P2003` -> 400 `INVALID_REFERENCE`, `P2024`/`P2028`/`P2034` -> 503 `DATABASE_RETRY`)
- Unexpected errors -> safe 500 `INTERNAL_ERROR` with non-sensitive server-side logging

Never expose passwords, tokens, database URLs, SQL errors, or stack traces in API responses.

## 7. Validation, Type Safety, and Security

- Strict TypeScript is mandatory (`strict: true`, `noUncheckedIndexedAccess: true`, zero `any`, `@typescript-eslint/consistent-type-imports`).
- Validate params, query, and body via dedicated `schema.ts` parsers and `validateRequest`.
- Explicitly pick permitted input fields to prevent mass assignment (never allow clients to modify roles, password hashes, organization ownership, or internal status metadata).
- Preserve server-side RBAC (`requireUser`, `requirePlatformAdmin`, `requireTenantAccess`, `requirePermission`) and tenant isolation on every protected endpoint.

## 8. API Response Conventions

Existing endpoints preserve the established `{ data: ... }` and `{ error: { code, message } }` contracts required by the frontend and integration tests.

- HTTP `204` responses must never include a JSON body.
- Use standard HTTP status codes (`200`, `201`, `204`, `400`, `401`, `403`, `404`, `409`, `422`, `500`, `503`).
- For new paginated endpoints, include `pagination: { page, limit, total, totalPages }`.

## 9. Service-Layer Caching & Query Efficiency

Follow [`CACHING_STRATEGY.md`](./CACHING_STRATEGY.md) whenever adding cached read paths or database queries:

- Implement Redis cache-aside reads (`cacheService.getOrLoadVersioned`) strictly inside `service.ts`, never in `controller.ts` or middleware.
- Use shared `node-redis` process connectivity (`server/src/infrastructure/redis/`) with `disableOfflineQueue: true`, circuit-breaking, and graceful fallback to PostgreSQL when Redis is unavailable.
- Use `v2` non-reusable UUID namespace generations (`NamespaceGenerationManager`) initialized atomically via `SET NX EX` and rotated post-commit; never rely on implicit numeric defaults or `INCR` on missing keys, and never use `KEYS`, `FLUSHALL`, or `FLUSHDB` in request paths.
- Always include tenant ID, canonical query hash, and effective authorization `scope` in cache keys.
- Never cache passwords, tokens, active sessions, RBAC/authorization decisions, payments, attendance, medical records, or audit logs.
- Every future module introducing caching must register its invalidation dependencies in `CACHE_INVALIDATION_MATRIX` (`cache.invalidation.ts`), invoke invalidation strictly **after** Prisma `$transaction(...)` commits, and verify with real-Redis tests.
- Use explicit Prisma `select` projections and supporting indexes for list endpoints to avoid over-fetching.

## 10. Verification & Regression Testing

Before completing any backend change, run:

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

All new modules and bug fixes must include focused unit and/or integration tests covering validation, centralized error forwarding, authorization/RBAC, and tenant isolation.
