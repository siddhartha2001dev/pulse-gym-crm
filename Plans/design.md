# Workspira CRM — System Design, Architecture and UI/UX

**Status:** Proposed implementation design  
**Related product requirements:** [prd.md](prd.md)  
**Implementation roadmap:** [readme.md](readme.md)

This document describes how the P0 requirements will be implemented. It is a design baseline, not evidence that the application, infrastructure, migrations, or hosting already exist.

## 1. Architecture overview

Workspira uses a compact TypeScript monorepo with one React client, one modular Express API, one PostgreSQL database, and shared types/schemas only where reuse is genuine.

```mermaid
flowchart LR
    Browser[React + TypeScript + Vite\nTailwind + shadcn/ui] -->|HTTPS /api/v1| API[Express modular monolith\nAuth + validation + services]
    API --> Prisma[Prisma Client 7\nPostgreSQL driver adapter]
    Prisma --> DB[(PostgreSQL\nshared schema, tenant scoped)]
    API --> Cookies[HttpOnly refresh-session cookie]
    Browser --> Query[TanStack Query\nserver-state cache]
    API --> Activity[Activity records\norganization scoped]
```

The backend is organized as a modular monolith. Modules are separated by business responsibility but run in one deployable process. Requests flow through authentication, tenant context, validation, controller, service, repository, and response/error handling layers.

### Design goals

- Keep the dependency graph understandable for one developer.
- Enforce tenant and role rules on the server.
- Keep business transactions in services, not controllers or UI code.
- Keep server state in TanStack Query and avoid duplicating it in Zustand.
- Make local development and CI reproducible with Docker and npm workspaces.
- Leave room for later growth without introducing microservices now.

## 2. Exact repository structure

The existing application folder is the only application root. Future implementation should use this structure:

```text
Workspira CRM/
├── Plans/
│   ├── prd.md
│   ├── design.md
│   └── readme.md
├── .github/
│   └── workflows/
│       ├── ci.yml
│       └── deploy.yml
└── workspira/
    ├── client/
    │   ├── public/
    │   ├── src/
    │   │   ├── app/                  # providers, app bootstrap, query client
    │   │   ├── components/
    │   │   │   ├── ui/               # shadcn/ui primitives
    │   │   │   └── common/            # app-level reusable components
    │   │   ├── features/
    │   │   │   ├── auth/
    │   │   │   ├── dashboard/
    │   │   │   ├── leads/
    │   │   │   ├── clients/
    │   │   │   ├── projects/
    │   │   │   ├── tasks/
    │   │   │   └── settings/
    │   │   ├── hooks/                # cross-feature hooks only
    │   │   ├── layouts/              # public and authenticated shells
    │   │   ├── lib/                  # API client, formatters, utilities
    │   │   ├── routes/               # route definitions and guards
    │   │   ├── styles/               # Tailwind entry and global CSS
    │   │   └── types/                # client-only view types
    │   ├── index.html
    │   ├── package.json
    │   ├── tsconfig.json
    │   └── vite.config.ts
    ├── server/
    │   ├── prisma/
    │   │   ├── schema.prisma
    │   │   ├── migrations/
    │   │   └── seed.ts
    │   ├── src/
    │   │   ├── config/               # validated environment and constants
    │   │   ├── db/                   # Prisma singleton and transaction helpers
    │   │   ├── middlewares/          # auth, tenant, role, errors, rate limit
    │   │   ├── modules/
    │   │   │   ├── auth/
    │   │   │   ├── organizations/
    │   │   │   ├── invitations/
    │   │   │   ├── members/
    │   │   │   ├── dashboard/
    │   │   │   ├── leads/
    │   │   │   ├── clients/
    │   │   │   ├── projects/
    │   │   │   ├── tasks/
    │   │   │   └── activities/
    │   │   ├── routes/                # /api/v1 router composition
    │   │   ├── utils/
    │   │   ├── types/
    │   │   ├── tests/
    │   │   ├── app.ts
    │   │   └── server.ts
    │   ├── prisma.config.ts
    │   ├── Dockerfile
    │   ├── package.json
    │   └── tsconfig.json
    ├── shared/
    │   ├── src/                       # only stable shared contracts/enums
    │   ├── package.json
    │   └── tsconfig.json
    ├── docker/
    │   ├── client.Dockerfile
    │   └── server.Dockerfile
    ├── docs/
    ├── docker-compose.yml
    ├── package.json
    ├── package-lock.json
    ├── .gitignore
    ├── .env.example
    └── README.md
```

`features/` owns feature screens, forms, queries, and feature-specific components; `components/` owns reusable UI; `layouts/` owns application chrome. A page is not duplicated into a separate `pages/` tree unless a later decision records a clear ownership rule.

Each backend business module contains:

```text
module/
├── controller.ts       # HTTP request/response translation
├── service.ts          # business rules and transactions
├── repository.ts       # Prisma queries with tenant scope
├── routes.ts           # route declarations and middleware order
├── validation.ts       # Zod request schemas
└── tests/              # focused unit/integration tests where useful
```

Dependency direction is `routes → controller → service → repository → db`. Repositories do not read request objects; controllers do not contain business transactions; services do not format HTTP responses. The `shared` package is limited to stable enums, DTO schemas, and validation contracts used by both sides. Prisma-generated server types remain server-owned.

## 3. Request and runtime flows

### 3.1 Backend request lifecycle

```mermaid
sequenceDiagram
    participant B as Browser
    participant M as Express middleware
    participant C as Controller
    participant S as Service
    participant R as Repository
    participant P as Prisma
    participant D as PostgreSQL
    B->>M: HTTPS request /api/v1
    M->>M: request ID, security headers, rate limit
    M->>M: authenticate access token
    M->>M: load user and organization context
    M->>C: validated request + auth context
    C->>S: typed command/query
    S->>R: organization-scoped operation
    R->>P: parameterized Prisma query
    P->>D: SQL with tenant predicates
    D-->>P: rows / transaction result
    P-->>R: typed result
    R-->>S: domain result
    S-->>C: response DTO
    C-->>B: consistent success or error response
```

### 3.2 Authentication lifecycle

```mermaid
sequenceDiagram
    participant U as User
    participant API as API
    participant DB as PostgreSQL
    U->>API: Register or login
    API->>DB: verify/create user and organization
    API->>DB: create hashed refresh-session record
    API-->>U: short-lived access token + Secure HttpOnly refresh cookie
    U->>API: API request with access token
    API-->>U: data or 401
    U->>API: refresh request with cookie
    API->>DB: hash lookup, expiry and revocation check
    API->>DB: revoke old session token; create replacement
    API-->>U: new access token + rotated refresh cookie
    U->>API: logout
    API->>DB: revoke current refresh session
    API-->>U: cleared cookie
```

### 3.3 Multi-tenant data flow

```mermaid
flowchart TD
    Request[Authenticated request] --> Identity[User identity from verified token]
    Identity --> Membership[Load active organization membership]
    Membership --> Context[Server-side RequestContext {userId, organizationId, role}]
    Context --> Service[Service validates action and target]
    Service --> Repository[Repository adds organizationId predicate]
    Repository --> DB[(Shared PostgreSQL schema)]
    DB --> Result[Only same-organization records]
```

The client may display organization information but never establishes tenant authority. Repositories receive `organizationId` from server context, not from a request body.

## 4. Database architecture

### 4.1 Entity model

The MVP uses PostgreSQL with Prisma. All IDs are UUIDs generated server-side or by the database layer. Timestamps are UTC `DateTime` values. Table and enum names shown below are illustrative Prisma model definitions, not generated migrations.

Core entities:

- `Organization`: tenant/workspace boundary.
- `User`: login identity and profile.
- `Membership`: user-to-organization role and active state; this keeps membership explicit while still enforcing one organization per user in MVP services.
- `WorkspaceInvitation`: expiring, single-use invitation to an organization.
- `RefreshSession`: hashed refresh-session token and revocation state.
- `Lead`: prospective customer and conversion source.
- `Client`: customer record.
- `Project`: delivery work linked to one client.
- `Task`: unit of work, optionally linked to a project.
- `Activity`: organization-scoped operational history.

### 4.2 Fields, constraints and relationships

| Entity              | Key fields and types                                                                                                                                                                                                            | Constraints and indexes                                                                                                                                          | Relationships / delete behavior                                                                                                                                                                                                                        | Tenant ownership      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------- |
| Organization        | `id UUID PK`, `name TEXT`, `createdAt`, `updatedAt`                                                                                                                                                                             | Name required; index on `createdAt`                                                                                                                              | Has memberships, invitations, leads, clients, projects, tasks, activities; organization deletion is restricted or an explicit owner-only lifecycle operation, not a normal MVP action                                                                  | Root tenant           |
| User                | `id UUID PK`, `email CITEXT/TEXT`, `passwordHash TEXT`, `firstName TEXT`, `lastName TEXT`, `isActive BOOL`, timestamps                                                                                                          | Unique normalized email; index on active state                                                                                                                   | Has one MVP membership, owned refresh sessions, authored activities; membership delete is restricted                                                                                                                                                   | Through membership    |
| Membership          | `id UUID PK`, `organizationId UUID`, `userId UUID`, `role enum`, `status enum`, timestamps                                                                                                                                      | Unique `(organizationId,userId)`; unique `userId` for MVP one-organization rule; indexes on `(organizationId,status)`                                            | Belongs to Organization and User; organization/user deletion is restricted until dependent sessions/records are handled                                                                                                                                | Organization-scoped   |
| WorkspaceInvitation | `id UUID PK`, `organizationId UUID`, `email TEXT`, `role enum`, `tokenHash TEXT`, `expiresAt`, `acceptedAt`, `revokedAt`, `invitedById`                                                                                         | Unique token hash; index `(organizationId,expiresAt)`; no plaintext token stored                                                                                 | Belongs to organization and inviter; revoke by status, preserve audit history                                                                                                                                                                          | Organization-scoped   |
| RefreshSession      | `id UUID PK`, `userId UUID`, `tokenHash TEXT`, `expiresAt`, `revokedAt`, `replacedById`, timestamps                                                                                                                             | Unique token hash; index `(userId,expiresAt)`                                                                                                                    | Belongs to user; cascade/revoke on user deactivation per auth policy                                                                                                                                                                                   | User via membership   |
| Lead                | `id UUID PK`, `organizationId UUID`, `name TEXT`, `email TEXT?`, `phone TEXT?`, `company TEXT?`, `status enum`, `assignedToId UUID?`, `followUpNotes TEXT?`, `nextFollowUpAt TIMESTAMP?`, `convertedClientId UUID?`, timestamps | Index `(organizationId,status)`, `(organizationId,assignedToId)`, `(organizationId,nextFollowUpAt)`; unique `(organizationId,convertedClientId)` where supported | Assigned member is `SET NULL` on deactivation; converted client relation is restricted/one-to-one; organization delete is restricted                                                                                                                   | Direct organizationId |
| Client              | `id UUID PK`, `organizationId UUID`, `name TEXT`, contact fields, timestamps                                                                                                                                                    | Index `(organizationId,name)`; optional normalized email index; unique conversion relation through Lead                                                          | Has projects and optional source lead; project delete behavior is restricted or explicit before client deletion                                                                                                                                        | Direct organizationId |
| Project             | `id UUID PK`, `organizationId UUID`, `clientId UUID`, `ownerId UUID?`, `name TEXT`, `description TEXT?`, `status enum`, `startDate DATE?`, `dueDate DATE?`, timestamps                                                          | Composite indexes `(organizationId,status)`, `(organizationId,clientId)`, `(organizationId,ownerId)`                                                             | Client deletion restricted when projects exist; owner `SET NULL` on deactivation; has tasks                                                                                                                                                            | Direct organizationId |
| Task                | `id UUID PK`, `organizationId UUID`, `projectId UUID?`, `assigneeId UUID`, `title TEXT`, `description TEXT?`, `status enum`, `priority enum`, `dueDate DATE?`, timestamps                                                       | Indexes `(organizationId,status)`, `(organizationId,assigneeId,status)`, `(organizationId,dueDate)`                                                              | Project deletion is restricted or tasks are explicitly reassigned/removed by service; assignee `SET NULL` is not allowed while assignment is required, so deactivation must reassign or leave a clearly unassigned state only if the schema permits it | Direct organizationId |
| Activity            | `id UUID PK`, `organizationId UUID`, `actorId UUID?`, `action TEXT`, `entityType TEXT`, `entityId UUID?`, `metadata JSONB?`, `createdAt`                                                                                        | Index `(organizationId,createdAt)` and `(organizationId,entityType,createdAt)`                                                                                   | Actor `SET NULL` on deactivation; organization-scoped history                                                                                                                                                                                          | Direct organizationId |

The final Prisma schema must choose exact database types and delete actions after verifying PostgreSQL and Prisma support. The table above is the contract to preserve, not a substitute for migration review.

### 4.3 Illustrative Prisma model conventions

Enums should be explicit and stable, for example `UserRole { OWNER MEMBER }`, `MembershipStatus { ACTIVE DEACTIVATED }`, `LeadStatus { NEW IN_PROGRESS WON LOST }`, `ProjectStatus { PLANNED ACTIVE COMPLETED }`, `TaskStatus { TODO IN_PROGRESS DONE }`, and `TaskPriority { LOW MEDIUM HIGH }`. API values may be serialized as lowercase strings if the transport contract requires it, but one mapping must be used consistently.

Every tenant-owned model stores `organizationId`, including records that could theoretically infer a tenant through another relation. This makes scope explicit and enables defensive checks. Services must verify that paired identifiers share the same organization before creating a relation.

### 4.4 ER diagram

```mermaid
erDiagram
    ORGANIZATION ||--o{ MEMBERSHIP : has
    USER ||--o| MEMBERSHIP : belongs_to
    ORGANIZATION ||--o{ WORKSPACE_INVITATION : issues
    USER ||--o{ WORKSPACE_INVITATION : creates
    USER ||--o{ REFRESH_SESSION : owns
    ORGANIZATION ||--o{ LEAD : owns
    MEMBERSHIP ||--o{ LEAD : assigned_to
    ORGANIZATION ||--o{ CLIENT : owns
    LEAD o|--o| CLIENT : converts_to
    ORGANIZATION ||--o{ PROJECT : owns
    CLIENT ||--o{ PROJECT : has
    MEMBERSHIP ||--o{ PROJECT : owns
    ORGANIZATION ||--o{ TASK : owns
    PROJECT o|--o{ TASK : contains
    MEMBERSHIP ||--o{ TASK : assigned_to
    ORGANIZATION ||--o{ ACTIVITY : records
    USER o|--o{ ACTIVITY : authors

    ORGANIZATION { uuid id PK string name }
    USER { uuid id PK string email string passwordHash boolean isActive }
    MEMBERSHIP { uuid id PK uuid organizationId FK uuid userId FK enum role enum status }
    WORKSPACE_INVITATION { uuid id PK uuid organizationId FK string tokenHash datetime expiresAt datetime acceptedAt }
    REFRESH_SESSION { uuid id PK uuid userId FK string tokenHash datetime expiresAt datetime revokedAt }
    LEAD { uuid id PK uuid organizationId FK string name enum status uuid convertedClientId FK }
    CLIENT { uuid id PK uuid organizationId FK string name }
    PROJECT { uuid id PK uuid organizationId FK uuid clientId FK string name enum status date dueDate }
    TASK { uuid id PK uuid organizationId FK uuid projectId FK uuid assigneeId FK string title enum status enum priority date dueDate }
    ACTIVITY { uuid id PK uuid organizationId FK uuid actorId FK string action string entityType uuid entityId datetime createdAt }
```

### 4.5 Lead conversion transaction

`convertLeadToClient(organizationId, leadId, input)` runs in one database transaction:

1. Load the lead using `id + organizationId` and lock or otherwise protect the row from concurrent conversion.
2. Confirm status is `WON` and `convertedClientId` is null.
3. Validate any chosen client identity and organization-scoped uniqueness rules.
4. Create the client.
5. Update the lead with `convertedClientId` and conversion timestamp/state.
6. Insert an activity record.
7. Commit; return the client and updated lead.

If any step fails, the transaction rolls back. A unique constraint or equivalent guarded update prevents two successful conversions under concurrency. A duplicate client policy must be explicit at implementation time; the MVP must never silently create two clients from one lead.

### 4.6 Project progress

Project progress is a presentation value derived from current tasks, not a stored editable percentage:

```text
if taskCount = 0: 0%
else: round(doneTaskCount / taskCount * 100)
```

Only tasks linked to the project and same organization are counted. A completed project may still display its final task-derived value; status and progress are separate concepts.

### 4.7 Member deactivation

Deactivation sets membership status to `DEACTIVATED`, prevents login and prevents new assignments. Existing lead assignments become unassigned (`SET NULL`). Existing project ownership becomes unassigned (`SET NULL`). Tasks require an explicit reassignment by the Owner or permitted Member before the member can be fully removed from required task ownership; if the product chooses nullable assignees, that choice must be reflected consistently in schema, UI, and acceptance tests. Activity actor references become nullable while the history remains.

The last active Owner cannot be deactivated. The service must check this inside the authorization transaction to avoid leaving the workspace without an owner.

## 5. Prisma integration design

### 5.1 Version assumption

The implementation baseline is Prisma 7.x with the explicit `prisma-client` generator and PostgreSQL driver adapter. Exact package versions and APIs must be checked against the official Prisma documentation and lockfile during Phase 1; examples from Prisma 5/6 and Prisma 7 must not be mixed.

The intended shape is:

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}
```

The datasource URL is supplied through `prisma.config.ts`, not duplicated in the schema. A representative configuration shape is:

```ts
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
```

The exact import and option names must be verified for the selected Prisma 7 minor version before coding.

### 5.2 Runtime client and adapter

The server constructs one Prisma client per process using the supported PostgreSQL adapter, conceptually:

```ts
const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
export const prisma = new PrismaClient({ adapter });
```

The final implementation must use the adapter package and generated-client import path that match the selected Prisma version. A global singleton pattern prevents connection multiplication during local hot reload. Shutdown handlers disconnect cleanly.

### 5.3 Environments and database URLs

| Environment               | Database                               | URL policy                                                                                                                                      |
| ------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Local development         | PostgreSQL Docker service              | `DATABASE_URL` points to the Compose service, for example `postgresql://...@db:5432/workspira` from a container or localhost port from the host |
| CI tests                  | Ephemeral PostgreSQL service/container | A job-only `DATABASE_URL`; never production credentials                                                                                         |
| Cloud development/preview | Neon branch or dedicated database      | `DATABASE_URL` uses the Neon pooled/runtime URL; credentials are secret-managed                                                                 |
| Production runtime        | Neon PostgreSQL                        | Application uses the Neon pooled connection URL suitable for runtime traffic                                                                    |
| Migration job             | Neon PostgreSQL                        | `DIRECT_DATABASE_URL` uses the Neon direct connection URL required for migrations, kept server-side                                             |

Database URLs never reach the client bundle. `.env.example` contains placeholders only. The server validates required environment variables at startup and fails clearly when configuration is incomplete.

### 5.4 Migrations and seed data

- Use `prisma migrate dev` only for local schema development and migration generation.
- Review generated SQL and commit migration files with the code change.
- Use `prisma migrate deploy` in the production release process.
- Never reset or push an uncontrolled schema to production.
- Seed only deterministic, sanitized demo data in local/demo environments.
- Production seeding is not automatic and must never contain real credentials.

## 6. Authentication and authorization

### 6.1 Registration

Registration validates email normalization, password policy, name, and company name. A transaction creates Organization, User, active Owner Membership, and an initial Activity if desired by the activity policy. Passwords use a modern slow password hash such as Argon2id; the chosen library and parameters are recorded in implementation configuration. The password is never logged or returned.

### 6.2 Tokens and cookies

- Access token: short-lived JWT, carried in the `Authorization: Bearer` header by the client API layer.
- Refresh token: opaque random secret, stored only as a hash in `RefreshSession` and delivered in a `Secure`, `HttpOnly` cookie.
- Cookie flags: `Secure` in non-local production, `HttpOnly`, `SameSite=Lax` where deployment topology allows; use `SameSite=None` only when separate origins require it and CSRF defenses are correspondingly enabled. Set a narrow `Path` such as `/api/v1/auth` when compatible.
- Refresh rotation: every successful refresh revokes the presented session and creates a replacement. Reuse of a revoked token revokes the token family/session chain as a theft response.
- Logout: revoke the current refresh session and clear the cookie.

The access token carries user identity and a membership reference/organization context only after server verification. Authorization still checks active membership and target ownership server-side.

### 6.3 CORS and CSRF

The API permits only configured frontend origins. Credentials are allowed only for the refresh-cookie flow. For cookie-authenticated state-changing endpoints, use an anti-CSRF mechanism appropriate to the deployment, such as a same-site policy plus a CSRF token/double-submit strategy when cross-site cookies are required. Do not treat CORS as CSRF protection.

### 6.4 Invitation security

Create a cryptographically random invitation secret, store only its hash, set an explicit expiry, bind it to organization and intended email, and mark it accepted/revoked atomically. The plaintext link is shown once to the Owner. Acceptance checks expiry, revocation, email policy, and current membership state. Invitation acceptance cannot switch an existing user into a second organization in the MVP.

### 6.5 Failure cases and tests

Test invalid credentials, brute-force rate limits, expired access tokens, refresh rotation and reuse, logout, deactivated users, expired/revoked invitations, last-Owner protection, cross-tenant IDs, Member-to-Owner endpoint attempts, and inactive assignee attempts.

## 7. REST API design

Base path: `/api/v1`. JSON responses use a consistent envelope:

```json
{ "data": {}, "meta": { "requestId": "..." } }
```

Errors use:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request could not be validated.",
    "fields": { "name": "Required" }
  },
  "meta": { "requestId": "..." }
}
```

List responses include `items` and pagination metadata: `page`, `pageSize`, `totalPages`, and `totalItems`. Default and maximum page sizes are server-controlled. Filters and sort fields are allow-listed. Dates are ISO 8601; IDs are opaque UUID strings.

### 7.1 Endpoint catalog

The following is the intentionally small P0 surface. All paths except public auth/invitation inspection require an active session.

| Method | Path                            | Auth / role                               | Purpose and inputs                                                         | Success / key errors                               |
| ------ | ------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------- |
| POST   | `/auth/register`                | Public                                    | Name, email, password, company name                                        | `201`; `400` validation, `409` duplicate email     |
| POST   | `/auth/login`                   | Public                                    | Email and password                                                         | `200`; `401` invalid credentials, `429` rate limit |
| POST   | `/auth/refresh`                 | Refresh cookie                            | No body                                                                    | `200`; `401` expired/revoked token                 |
| POST   | `/auth/logout`                  | Authenticated                             | No body                                                                    | `204`; safe when already logged out                |
| GET    | `/auth/me`                      | Authenticated                             | Current user, role, organization summary                                   | `200`; `401`                                       |
| GET    | `/organizations/current`        | Authenticated                             | Current organization details                                               | `200`; `401`                                       |
| PATCH  | `/organizations/current`        | Owner                                     | Company name                                                               | `200`; `403`, `422`                                |
| GET    | `/members`                      | Authenticated                             | List current organization members                                          | `200`; `401`                                       |
| PATCH  | `/members/:memberId/deactivate` | Owner                                     | Deactivate one member                                                      | `200`; `403`, `404`, `409` last Owner              |
| POST   | `/invitations`                  | Owner                                     | Intended email and Member role                                             | `201`; `403`, `422`                                |
| GET    | `/invitations/:token`           | Public token lookup                       | Minimal non-sensitive invitation preview                                   | `200`; `404/410`                                   |
| POST   | `/invitations/:token/accept`    | Public or authenticated                   | Account details if needed                                                  | `200`; `400`, `409`, `410`                         |
| GET    | `/dashboard/summary`            | Authenticated                             | KPIs, pipeline, upcoming tasks, recent activity                            | `200`                                              |
| GET    | `/leads`                        | Authenticated                             | `page`, `pageSize`, `search`, `status`, `assigneeId`, `sort`               | `200`; `400` invalid filter                        |
| POST   | `/leads`                        | Authenticated                             | Lead fields, optional assignee/follow-up                                   | `201`; `422`                                       |
| GET    | `/leads/:leadId`                | Authenticated                             | Lead detail                                                                | `200`; `404` scoped not found                      |
| PATCH  | `/leads/:leadId`                | Authenticated                             | Editable lead fields                                                       | `200`; `403`, `404`, `422`                         |
| DELETE | `/leads/:leadId`                | Owner                                     | Delete lead                                                                | `204`; `403`, `404`                                |
| POST   | `/leads/:leadId/convert`        | Authenticated with lead update permission | Optional client overrides                                                  | `201`; `409` already converted, `422` not won      |
| GET    | `/clients`                      | Authenticated                             | `page`, `pageSize`, `search`, `sort`                                       | `200`                                              |
| POST   | `/clients`                      | Authenticated                             | Client fields                                                              | `201`; `422`                                       |
| GET    | `/clients/:clientId`            | Authenticated                             | Client and linked projects                                                 | `200`; `404`                                       |
| PATCH  | `/clients/:clientId`            | Authenticated                             | Client fields                                                              | `200`; `404`, `422`                                |
| DELETE | `/clients/:clientId`            | Owner                                     | Delete if referential rules allow                                          | `204`; `409` linked projects                       |
| GET    | `/projects`                     | Authenticated                             | `page`, `status`, `clientId`, `ownerId`, `search`                          | `200`                                              |
| POST   | `/projects`                     | Authenticated                             | Client, name, owner, dates, status                                         | `201`; `422`                                       |
| GET    | `/projects/:projectId`          | Authenticated                             | Project, task summary, progress                                            | `200`; `404`                                       |
| PATCH  | `/projects/:projectId`          | Authenticated                             | Editable project fields                                                    | `200`; `404`, `422`                                |
| DELETE | `/projects/:projectId`          | Owner                                     | Delete subject to task policy                                              | `204`; `409` linked tasks                          |
| GET    | `/tasks`                        | Authenticated                             | `page`, `status`, `priority`, `projectId`, `assigneeId`, `mine`, `overdue` | `200`                                              |
| POST   | `/tasks`                        | Authenticated                             | Title, project, assignee, description, due date, priority, status          | `201`; `422`                                       |
| GET    | `/tasks/:taskId`                | Authenticated                             | Task detail                                                                | `200`; `404`                                       |
| PATCH  | `/tasks/:taskId`                | Authenticated                             | Editable task fields                                                       | `200`; `404`, `422`                                |
| DELETE | `/tasks/:taskId`                | Owner                                     | Delete task                                                                | `204`; `403`, `404`                                |
| GET    | `/activities`                   | Authenticated                             | Organization-scoped recent activity with bounded pagination                | `200`                                              |
| GET    | `/health`                       | Public/operational                        | Process and database readiness appropriate to environment                  | `200` or `503`                                     |

There are no endpoints for excluded features. Controllers must not accept arbitrary `organizationId` fields. All request bodies are Zod-validated, and all IDs are checked for current-organization ownership in services.

### 7.2 HTTP status policy

Use `200` for reads/updates, `201` for creates, `204` for successful deletes/logout without a response body, `400` for malformed requests, `401` for missing/invalid authentication, `403` for authenticated but unauthorized actions, `404` for scoped absence, `409` for state/uniqueness conflicts, `422` for semantically invalid fields, `429` for rate limits, and `500` only for unexpected server failures.

## 8. Frontend architecture

### 8.1 Routes

Public routes:

```text
/login
/register
/invite/:token
```

Authenticated routes:

```text
/app/dashboard
/app/leads
/app/leads/new
/app/leads/:leadId
/app/clients
/app/clients/new
/app/clients/:clientId
/app/projects
/app/projects/new
/app/projects/:projectId
/app/tasks
/app/tasks/new
/app/tasks/:taskId
/app/settings/profile
/app/settings/company
/app/settings/team
```

The sidebar labels these routes as exactly Dashboard, Leads, Clients, Projects, Tasks, and Settings. Settings subsections do not become top-level navigation destinations.

### 8.2 State and data fetching

- TanStack Query owns server state, cache invalidation, retries, and query loading/error status.
- Query keys are feature-scoped, e.g. `['leads', { filters }]`, `['clients', clientId]`, `['projects', projectId]`, `['tasks', { filters }]`, and `['dashboard', 'summary']`.
- Mutations invalidate the smallest affected query set and update navigation counts only through fresh server data.
- The API client centralizes base URL, JSON parsing, access-token attachment, 401 refresh behavior, and error normalization.
- React Hook Form and Zod own form state and client-side validation that mirrors server constraints.
- Zustand is not needed for the initial implementation. It may be introduced only for a concrete cross-feature client state that is not server state, with an ADR.

### 8.3 Session handling

Keep access-token memory scoped to the app runtime. Do not store refresh tokens in localStorage. On application startup, call `/auth/me` or a session bootstrap query; on a refreshable 401, perform one coordinated refresh request, retry the original request once, and redirect to Login when refresh fails. Avoid infinite refresh loops.

### 8.4 Responsive shell

Desktop uses a persistent left sidebar and compact top header. Mobile replaces the persistent sidebar with an accessible drawer/sheet triggered from the header. Navigation state, focus return, and escape-to-close must be handled by the UI primitive. Tables may switch to stacked cards or horizontal scroll with preserved row actions on narrow screens.

## 9. UI/UX design system

### 9.1 Visual direction

Workspira uses a restrained light theme: professional, minimal, modern, spacious but compact, and information-first. It should feel like a considered small-business tool rather than a generic AI dashboard. There is no MVP dark mode.

### 9.2 Proposed design tokens

Token names should map cleanly to Tailwind/shadcn CSS variables.

| Token group   | Proposed values                                                                      |
| ------------- | ------------------------------------------------------------------------------------ |
| Brand primary | Deep indigo `#3657C8`; hover `#2947AE`; focus ring `#7C93E6`                         |
| Accent        | Muted teal `#2E8B83` for positive operational emphasis                               |
| Page surface  | `#F7F8FB`; card/surface `#FFFFFF`; elevated surface `#FCFCFE`                        |
| Text          | Primary `#172033`; secondary `#59657A`; muted `#7B879B`; inverse `#FFFFFF`           |
| Border        | `#E2E6EF`; stronger `#CBD2E0`                                                        |
| Semantic      | Success `#257A57`; warning `#A66A12`; danger `#B5424B`; info `#3E6FAE`               |
| Typography    | Inter or system UI stack; 14px body, 12px metadata, 24–32px page headings            |
| Spacing       | 4px base scale: 4, 8, 12, 16, 20, 24, 32, 40, 48                                     |
| Radius        | 6px controls, 10px cards, 12px dialogs; avoid excessive pill shapes                  |
| Shadows       | Subtle `0 1px 2px rgba(23,32,51,.06)` and dialog elevation only                      |
| Controls      | 36px compact buttons, 40px default buttons, 40px inputs; 44px touch target on mobile |
| Table density | 44–48px rows, 16px horizontal cell padding, clear header contrast                    |
| Breakpoints   | `sm 640`, `md 768`, `lg 1024`, `xl 1280`                                             |

Color is never the only status signal; use labels, icons, and text. Confirm contrast during implementation.

### 9.3 Layout rules

- Desktop sidebar width: approximately 232px; header height: approximately 56px.
- Page content uses a max-width container and 24px desktop / 16px mobile padding.
- Primary action is placed consistently in the page header or form footer.
- Filters align in a compact toolbar above tables; on mobile they wrap or move into a filter sheet.
- Empty states explain what the user can do next and offer one relevant action.
- Destructive actions use confirmation dialogs with a clear consequence.
- Modals are for short forms or confirmations; full-page forms are used when a workflow needs context.

### 9.4 Screen specifications

#### Login

Structure: centered brand mark/wordmark, concise welcome heading, email and password fields, primary Sign in button, validation and server error area, link to Register. Desktop has a quiet supporting panel or background treatment without marketing claims; mobile uses a single-column form. Loading disables submit; invalid credentials use a non-sensitive message.

#### Registration

Structure: name, email, password, company name, password guidance, Create workspace button, link to Login. Explain that registration creates a workspace and Owner account. Preserve entered non-secret fields on validation failure. Mobile is one column.

#### Dashboard

Structure: page heading and date/context, four KPI cards, two-column content area with lead pipeline and My upcoming tasks, recent activity list. On mobile cards stack two per row or one per row depending width. Empty states explain how to create the first lead, client, project, or task.

#### Leads list

Structure: heading + New lead action, search/status/assignee filters, table with name, company/contact, status, assignee, next follow-up, updated date, row menu. Mobile uses cards or horizontal scroll with name/status prominent. Loading uses table skeleton; no-results separates “no records” from “filters returned nothing.”

#### Lead create/edit

Structure: breadcrumb, title, form sections for identity/contact, status and assignment, follow-up notes/date, footer Cancel/Save. Edit view adds Convert to client only when status is Won and not already converted. Confirmation explains conversion outcome.

#### Clients list

Structure: heading + New client, search, directory table/cards with name, company/contact, project count, updated date. Empty state offers New client. Delete is Owner-only and explains linked-project constraints.

#### Client details

Structure: client heading with contact summary and Edit action, details card, linked projects table/list, New project action, activity context if available. Mobile stacks summary and project sections.

#### Projects list

Structure: heading + New project, filters for status/client/owner, table with name, client, status, owner, due date, progress. Progress is a compact bar plus percentage and “tasks” label; it is not editable directly.

#### Project details

Structure: breadcrumb, project name/status, client link, owner and dates, description, progress summary, linked task list, New task action. Task filters may be local to the project view. On mobile, metadata stacks before tasks.

#### Tasks list

Structure: heading + New task, tabs or segmented filters for All/My Tasks, filters for status/priority/project/assignee/overdue, table/cards with title, project, assignee, priority, status, due date. Overdue is shown with text and icon. Quick status changes need confirmation only when destructive or ambiguous.

#### Task create/edit

Structure: title, project selector, assignee selector, description, priority, status, due date, save/cancel. The project selector only lists current-organization projects; assignee selector excludes deactivated members. Mobile is a single-column form.

#### Settings

Structure: settings heading and three internal tabs/sections: My Profile, Company Settings, Team Members. Company Settings and Team Members show Owner-only controls with a clear read-only/permission state to Members. Profile includes password change with current/new/confirm fields.

#### Team invitations

Within Team Members: active member list, invitation form for email, generated invitation link panel with copy action, expiry/status, revoke action, and a compact explanation that delivery is manual in MVP. Do not expose stored token secrets beyond the generated link presentation.

### 9.5 Interaction states

Every data screen defines loading skeletons, error retry, empty state, no-results state, field validation, disabled submission while saving, optimistic behavior only where safe, success feedback, and destructive confirmation. Toasts supplement—not replace—inline accessible feedback.

## 10. Docker architecture

Local Compose supports `client`, `server`, and `db` services. The database is PostgreSQL with a named volume and a health check. The API depends on database health, not merely container start. The client calls the API through configured environment values; no database port is exposed in production images.

```mermaid
flowchart LR
    Client[client service\nVite dev or static production] -->|HTTP| Server[server service\nExpress]
    Server -->|internal network| DB[(db service\nPostgreSQL volume)]
    Server -->|healthcheck| DB
```

Development images may mount source for hot reload. Production images are multi-stage: install/build in a builder stage, copy only runtime artifacts to a minimal runtime stage, run as a non-root user, and execute only the approved server start command. The backend release process runs `prisma migrate deploy` as a controlled step before or during startup according to hosting constraints; it must not run `migrate dev` in production.

Compose documents service names, ports, health checks, named volumes, internal network, environment variables, shutdown behavior, and a safe startup sequence. Redis is not included.

## 11. CI pipeline

```mermaid
flowchart LR
    PR[Pull request] --> Install[npm ci]
    Install --> Generate[Prisma generate]
    Generate --> Static[lint + format check + typecheck]
    Generate --> DB[Test PostgreSQL]
    DB --> Migrate[Test migrations]
    Migrate --> Tests[Vitest + Supertest integration tests]
    Static --> Build[client + server builds]
    Tests --> Build
    Build --> Docker[Optional Docker build verification]
    Docker --> Merge[Required checks before merge]
    Merge --> Main[Main branch]
```

Pull requests run dependency installation from the lockfile, Prisma Client generation, ESLint, Prettier check, TypeScript checks, a temporary PostgreSQL service, test migrations, unit tests, Supertest API integration tests, client build, and backend build. Docker build verification may be a separate required or advisory check depending on runner time.

Main runs the same checks and can publish build artifacts or trigger a deployment workflow later. CI uses a dedicated test database and synthetic secrets only. No production database credentials are present in pull-request jobs.

## 12. CD and hosting design

```mermaid
flowchart LR
    User[Browser] --> Vercel[Vercel\nReact frontend + HTTPS]
    Vercel --> Render[Render\nDockerized Express API]
    Render --> Neon[Neon PostgreSQL\npooled runtime connection]
    Migration[Controlled migration step] --> NeonDirect[Neon direct migration URL]
```

Target topology:

- Frontend: Vercel build from the client workspace, environment variable for API origin, HTTPS by default.
- Backend: Render Docker deployment from `server/Dockerfile` or the agreed root context, health endpoint, start command, runtime secrets, and configured frontend origin.
- Database: Neon PostgreSQL, pooled URL for runtime and direct URL for migrations when required.

Production configuration includes JWT signing secret, cookie settings, allowed origins, runtime database URL, migration URL, and rate-limit settings through hosting secret stores. DNS points the chosen frontend/API domains to Vercel/Render; HTTPS is required. CORS and cookie `SameSite`/domain behavior must be verified against the final domain arrangement.

Backups and retention follow Neon’s selected plan and must be documented once chosen. Rollback means redeploying a previously known application image and, for incompatible schema changes, following an explicitly reviewed migration strategy. No hosting is claimed to be deployed by this documentation task.

## 13. Security architecture

| Threat                    | Controls                                                                            | Verification                                                 |
| ------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| SQL injection             | Prisma parameterized queries; no raw SQL from user input                            | Injection strings in API tests; code review of raw-query use |
| XSS                       | React escaping; avoid unsafe HTML; sanitize any future rich text                    | Security review and payload tests                            |
| CSRF                      | Strict CORS, secure cookie policy, CSRF strategy for cookie-authenticated mutations | Cross-origin request tests and deployment smoke test         |
| Brute-force login         | IP/account-aware rate limit, generic credential error, logging without secrets      | Repeated-login integration test                              |
| Credential exposure       | Argon2id-style hash, no password/token logs, secret manager, no client DB URLs      | Log inspection and secret scanning                           |
| Refresh-token theft       | Opaque random token, hash at rest, rotation, reuse detection, revocation            | Rotation/reuse tests                                         |
| Cross-tenant leak         | Server-derived RequestContext, organization predicates, composite validation        | Two-organization isolation suite for every module            |
| IDOR                      | Load target by `organizationId + id`; not-found behavior avoids disclosure          | Foreign-ID tests for read/update/delete                      |
| Unauthorized modification | Backend role middleware plus service checks                                         | Owner/Member matrix tests                                    |
| Sensitive logs            | Structured redaction, request IDs, no auth headers/cookies/passwords                | Logger unit tests and review                                 |
| Insecure member lifecycle | Last Owner check, deactivated-user rejection, assignment rules                      | Membership lifecycle tests                                   |

Every tenant-owned create/update/delete operation must answer: which organization comes from server context, which related records are checked in that organization, which role is required, and what happens on deactivated references?

## 14. Testing architecture

### Unit tests

Test pure validation, status transitions, pagination/filter parsing, project-progress calculation, token hashing helpers, error mapping, and permission predicates without requiring the full app.

### Integration tests

Run against PostgreSQL with migrations. Cover registration transaction, login/logout/refresh rotation, invitations, role enforcement, tenant isolation, lead conversion atomicity and duplicate prevention, client ownership, project creation, task assignment, deactivation, dashboard aggregation, and activity creation.

### Minimal end-to-end smoke tests

Against a local Compose or test deployment, verify: register → dashboard → create lead → mark won → convert client → create project → create task → mark task done → observe dashboard/project progress → invite member. Include invalid-login and forbidden-settings checks.

### Test data policy

Factories create at least two organizations, two Owners/Members, and records in each tenant. Tests must fail if a query accidentally omits the tenant predicate. Seed/demo data is separate from test fixtures.

## 15. Architecture Decision Records

### ADR-001 — Modular monolith

**Decision:** One modular Express API.  
**Why:** The product has a small feature surface and one developer. Module boundaries provide maintainability without deployment, messaging, and observability overhead.  
**Trade-off:** A defect or deploy affects the whole API; boundaries must be enforced by code review and tests.

### ADR-002 — PostgreSQL

**Decision:** PostgreSQL as the system of record.  
**Why:** The CRM has relational ownership, tenant, status, and transactional conversion rules. PostgreSQL provides constraints, indexes, JSONB for bounded activity metadata, and strong local/cloud parity.  
**Trade-off:** Schema migrations and connection management require discipline.

### ADR-003 — Prisma

**Decision:** Prisma 7 with explicit generated client and supported PostgreSQL adapter.  
**Why:** Type-safe queries, migration workflow, and approachable schema improve a TypeScript portfolio project.  
**Trade-off:** Prisma conventions and driver-adapter changes must be tracked carefully, and complex SQL may require deliberate escape hatches.

### ADR-004 — Shared-schema multi-tenancy

**Decision:** Shared PostgreSQL database/schema with explicit `organizationId` on tenant-owned tables.  
**Why:** Simple operations and cost for small tenants while preserving a clear isolation model.  
**Trade-off:** Isolation is an application and query-discipline responsibility; tests and composite checks are mandatory. Database-per-tenant is deferred.

### ADR-005 — npm workspaces

**Decision:** Root npm workspaces for client, server, and optional shared package.  
**Why:** One lockfile and simple scripts suit the compact monorepo.  
**Trade-off:** Workspace boundaries and package scripts must remain explicit to avoid hidden coupling.

### ADR-006 — Docker

**Decision:** Docker Compose locally and multi-stage images for deployment.  
**Why:** Reproducible PostgreSQL/API development and a clear Render deployment artifact.  
**Trade-off:** Compose and image maintenance add some setup cost.

### ADR-007 — Vercel + Render + Neon

**Decision:** Vercel frontend, Render backend, Neon PostgreSQL.  
**Why:** They provide a straightforward portfolio-friendly separation of static frontend, Dockerized API, and managed relational database.  
**Trade-off:** Separate origins make CORS, cookie, and deployment coordination more important.

### ADR-008 — Two roles only

**Decision:** Owner and Member.  
**Why:** This matches the small-team problem and keeps authorization explainable.  
**Trade-off:** More nuanced permissions require a future product decision, not ad hoc flags.

### ADR-009 — No Redis or microservices initially

**Decision:** No Redis, message broker, or microservice split.  
**Why:** The MVP has no requirement for distributed queues, shared cache, or asynchronous workflows. PostgreSQL and the modular API are sufficient.  
**Trade-off:** If later workloads require background processing, introduce it after measuring a concrete need and documenting a new ADR.
