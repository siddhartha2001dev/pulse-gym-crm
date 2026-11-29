# PULSE — Gym Management CRM

PULSE is a TypeScript monorepo for a multi-tenant gym management CRM. The product requirements and implementation roadmap live one directory above this application folder in [`../Plans/`](../Plans/).

## Workspace packages

- `client`: React + Vite frontend with two authentication portals: Pulse Control for Master Admins and PULSE Gym for tenant users. The Gym Portal renders role-specific Super Admin, Trainer and Member workspaces through RBAC.
- `server`: Express API foundation.
- `shared`: small cross-package contracts only.

## Backend module convention

Every backend domain lives under `server/src/modules/<Module_Name>/` and follows the same boundary:

```text
<Module_Name>/
├── schema.ts       # request/domain validation contracts
├── controller.ts   # HTTP request/response translation
├── route.ts        # module route declarations
├── service.ts      # business rules and transactions
├── repository.ts   # scoped Prisma access
├── policy.ts       # authorization rules when needed
├── types.ts        # module-owned TypeScript types
├── auth/            # authentication implementation owned by User_module
│   ├── service.ts
│   └── service.test.ts
└── tests/
```

The identity module follows this convention at `server/src/modules/User_module/`. `app.ts` only composes module routers and platform middleware; domain routes and business logic stay inside their owning module.

## Local setup

```bash
npm install
cp .env.example .env
npm run dev
```

The client runs on `http://localhost:5173` and the API health endpoint is available at `http://localhost:4000/api/v1/health`.

## Docker development

Start the API and client together against the configured Neon Postgres database:

```bash
docker compose up --build
```

Compose loads the root `.env`, applies committed Prisma migrations to Neon, and starts the API and client. No local PostgreSQL container is used.

Development source files are bind-mounted into the containers. Client changes use Vite HMR and server changes are watched by `tsx`, so normal TypeScript, CSS, and component edits appear without restarting Docker. Dependency changes, Dockerfile/Compose changes, environment changes, and Prisma schema/migration changes require a deliberate restart or rebuild; the server regenerates Prisma Client and applies committed migrations at startup.

## Verification

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

To run the PostgreSQL integration tests explicitly, set `TEST_DATABASE_URL` to a migrated test database before running `npm test`. GitHub Actions provisions this database automatically.

The current client implements the two portal shells, database-backed authentication, platform-to-gym onboarding, and the first gym people-management slice. Gym Super Admins can create tenant-owned member records, optionally invite members, invite trainers, activate accepted trainer profiles, and deactivate or reactivate people. Trainers and members use the same Gym Portal login and receive role-scoped navigation and authorization. Plans, subscriptions, attendance, billing, scheduling and coaching workflows continue to land incrementally from the roadmap.

## User hierarchy and portal model

1. **Master Admin** is a platform role. It signs in through `/platform/login`, creates gym tenants and provisions their first Super Admin.
2. **Super Admin** is the tenant role persisted as `GYM_ADMIN`. It signs in through the common Gym Portal and manages that gym's members, trainers and operations.
3. **Trainer** is a tenant role created by a Super Admin. It uses the same Gym Portal login and receives only trainer-scoped navigation and APIs.
4. **Member** is a tenant role optionally linked to a gym member record. It uses the same Gym Portal login and receives only self-service navigation and APIs.

There are only two authentication boundaries: `/platform/*` and `/gym/:gymSlug/*`. `TRAINER` and `MEMBER` are RBAC contexts inside the Gym Portal, not separate top-level portals. Accounts with more than one role can switch authorized role contexts from the workspace selector; the selected context is represented by the `role` query parameter and is still revalidated by the API.

## Master Admin gym provisioning

Sign in at `http://localhost:5173/platform/login`, open **Gyms**, and submit the gym plus its first administrator. The API creates the organization and a hashed, seven-day, one-time provisioning invitation in one transaction, then sends a Brevo transactional email containing a gym-specific setup link. The link opens `/gym/<gym-slug>/login`; the invitee creates their own password, verifies the email through the link, receives the `GYM_ADMIN` membership, and enters the role-scoped Gym Portal. In development the same link is also shown in Pulse Control for testing.

The API routes are `POST /api/v1/platform/gyms` (platform-admin only) and `POST /api/v1/gym-invitations/accept` (public one-time acceptance). Set `BREVO_SENDER_EMAIL` to a sender verified in Brevo before using production delivery; only then hide the development link with `EXPOSE_INVITATION_LINK=false`.

Email delivery prefers Brevo SMTP when `BREVO_SMTP_USER` and `BREVO_SMTP_PASSWORD` are configured. `BREVO_SMTP_PASSWORD` must be the Brevo SMTP key (normally prefixed `xsmtpsib-`), not the REST API key (prefixed `xkeysib-`). If SMTP credentials are absent, the app falls back to Brevo's REST email API using `BREVO_API_KEY`.

## Gym people management

Inside a gym workspace, **Members** is available at `/gym/<gym-slug>/members` and **Trainers** at `/gym/<gym-slug>/trainers`. The API is tenant-scoped:

- `GET|POST /api/v1/organizations/:organizationId/members`
- `PATCH /api/v1/organizations/:organizationId/members/:memberId`
- `GET|POST /api/v1/organizations/:organizationId/trainers`
- `PATCH /api/v1/organizations/:organizationId/trainers/:trainerId`
- `POST /api/v1/gym-invitations/accept` accepts platform, trainer and member invitations atomically.

Member records are separate from global user identities, so a walk-in member does not need an account. Trainer access is created through a one-time invitation and becomes active only after the trainer accepts it. The schema migration is forward-only and uses `GymMember`, `TrainerProfile`, role-aware tenant memberships, and workspace invitations.
