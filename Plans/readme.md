# Workspira CRM — Master Implementation Roadmap

**Status:** Planning baseline  
**Purpose:** Documentation entry point for a future coding agent or human developer  
**Product requirements:** [prd.md](prd.md)  
**Technical and UI/UX design:** [design.md](design.md)

This is not the public repository README. It explains how to use the two authoritative planning documents, how to implement Workspira incrementally, and what evidence is required before calling a phase complete.

## 1. Documentation index

| Document               | Meaning                                       | Use it for                                                                                                 |
| ---------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [prd.md](prd.md)       | Product Requirements Document                 | What Workspira must accomplish, who it serves, priorities, workflows, permissions, and acceptance criteria |
| [design.md](design.md) | System Design + Software Architecture + UI/UX | How the requirements should be implemented, tested, secured, organized, and deployed                       |
| `readme.md`            | Execution order and delivery standard         | Which phase to implement, dependencies, tracking, validation, risks, and handoff protocol                  |

The PRD is the source of product scope. The Design document is the source of technical and interaction decisions. This roadmap coordinates them; it must not silently introduce another product scope.

## 2. Development principles

1. Read the PRD before implementation.
2. Read the relevant design sections before changing code or schema.
3. Check existing code and configuration before making changes.
4. Implement only the selected phase.
5. Do not add features outside the PRD.
6. Preserve the approved modular-monolith, PostgreSQL, Prisma, and npm-workspaces architecture.
7. Write tests for critical business rules, especially tenancy, authorization, authentication, and conversion.
8. Validate every phase before proceeding.
9. Keep documentation aligned with implementation.
10. Avoid unrelated refactoring.
11. Do not modify completed modules unnecessarily.
12. Never claim a feature is complete without validation evidence.

The original repository baseline was empty: `Plans/` existed, `workspira/client/` and `workspira/server/` were empty, and no initialized application configuration was found. Phase 0 integration has now added the workspace foundation and a minimal client/server/shared shell. The empty `workspira/server/user_module/` directory is still not treated as an implemented module.

## 3. Implementation phases

### Phase 0 — Repository foundation

**Requirements/design references:** architecture structure, maintainability requirements, `AUTH-001` preparation, `TENANT-001` preparation.

Deliver:

- Root npm workspace configuration for `client`, `server`, and optional `shared`.
- Client/server package setup without duplicate application roots.
- TypeScript configuration and shared compiler conventions.
- ESLint and Prettier configuration.
- `.env.example`, `.gitignore`, basic scripts, and root README handoff.
- A decision on whether the initial shared package contains any genuinely shared contracts.
- Root-level GitHub Actions CI and deployment-readiness artifact workflows targeting `workspira/`.

Validation: clean install from the lockfile, lint, format check, typecheck, API smoke tests, client/server builds, and workflow commands aligned with the same scripts.

### Phase 1 — Database, Prisma and Docker

**Requirements/design references:** database section, `TENANT-003` through `TENANT-006`, `PROJECT-005`, `TASK-007`.

Deliver:

- PostgreSQL Docker service and named volume.
- Prisma 7.x configuration with explicit `prisma-client` generator and supported PostgreSQL driver adapter.
- Initial relational schema for Organization, User, Membership, WorkspaceInvitation, RefreshSession, Lead, Client, Project, Task, and Activity.
- Reviewed baseline migration and deterministic local seed strategy.
- Prisma client singleton, validated database environment, and safe connection lifecycle.
- Express health endpoint and Compose health checks.

Validation: start Compose, apply migration, connect through the API, run automated database integration tests, verify the deterministic seed, build both Docker images, and confirm no database secret reaches client code.

### Phase 2 — Authentication and multi-tenancy

**Requirements/design references:** `AUTH-*`, `TENANT-*`, role matrix, auth/security design.

Deliver:

- Registration with organization creation transaction.
- Login, logout, refresh-token rotation, revocation, and expiry.
- Secure password hashing and rate limiting.
- Owner/Member membership and authorization middleware.
- Server-derived tenant context and protected route helpers.
- Invitation creation/acceptance basics and isolation tests.

Validation: authentication and authorization integration suite, two-organization isolation suite, refresh reuse test, expired invitation test, and last-Owner protection test.

### Phase 3 — Frontend foundation

**Requirements/design references:** six-destination navigation, UI/UX design system, `AC-QUALITY-01` and `AC-QUALITY-02`.

Deliver:

- Tailwind CSS and shadcn/ui setup.
- Design tokens and reusable UI primitives.
- Public/authenticated layouts and React Router routes.
- Responsive sidebar/header shell.
- Login, registration, and invitation entry UI.
- API client, TanStack Query provider/query conventions, error normalization, and session bootstrap.
- React Hook Form + Zod form pattern.

Validation: keyboard/focus review, responsive shell review, route guard tests, client build, and API error-state smoke test.

### Phase 4 — Leads and clients

**Requirements/design references:** `LEAD-*`, `CLIENT-*`, lead conversion transaction, module screen specifications.

Deliver:

- Lead schema/API/UI with table list, search, status filters, assignment, notes, and follow-up date.
- Client schema/API/UI with directory and detail view.
- Won-lead conversion transaction and duplicate prevention.
- Tenant-aware and authorization tests.
- Activity records for meaningful record changes.

Validation: create/update/delete rules, cross-tenant reference rejection, won-only conversion, concurrent/duplicate conversion protection, and client linked-project placeholder behavior.

### Phase 5 — Projects and tasks

**Requirements/design references:** `PROJECT-*`, `TASK-*`, task-based progress, deactivation assignment rules.

Deliver:

- Project schema/API/UI linked to clients.
- Task schema/API/UI linked to projects.
- Member assignment, status, priority, due date, filters, My Tasks, and overdue view.
- Task-based progress calculation.
- Active-member validation and deactivation behavior.

Validation: invalid client/project/member references, task filtering, overdue behavior, project progress determinism, status transitions, and member deactivation tests.

### Phase 6 — Dashboard and settings

**Requirements/design references:** `DASH-*`, `SETTINGS-*`, dashboard aggregation and team invitation screens.

Deliver:

- Organization-scoped KPI aggregation.
- Lead pipeline summary, My upcoming tasks, and recent activity.
- Profile and password change UI.
- Owner-only company settings.
- Team member list, invitation links, revoke/accept lifecycle, and member deactivation.

Validation: dashboard counts against fixtures, organization-scoped activity, Owner/Member UI and API checks, invitation expiry/reuse, and last-Owner protection.

### Phase 7 — Testing, quality and CI

**Requirements/design references:** non-functional requirements, security architecture, testing architecture.

Deliver:

- Unit test coverage for validation, permissions, progress, and auth helpers.
- PostgreSQL integration suite for all critical workflows.
- Tenant-isolation and authorization matrix tests.
- Client/server build checks and error-handling improvements.
- GitHub Actions CI with test PostgreSQL, migrations, lint, typecheck, tests, builds, and optional Docker verification.

Validation: required checks pass from a clean checkout; no production credentials are used in CI; failure output is actionable.

### Phase 8 — Production deployment

**Requirements/design references:** hosting, Docker, CD, security, and operational sections.

Deliver:

- Neon production database configuration.
- Render Dockerized backend deployment.
- Vercel frontend deployment.
- Environment/secrets configuration and production migration process.
- CORS/cookie verification for final domains.
- Health checks, monitoring configuration, backup/restore notes, rollback plan, and production smoke test.

Validation: authenticated production smoke flow, tenant isolation smoke checks, HTTPS, health endpoint, no secret exposure, and reviewed migration output. Do not claim deployment until these checks are recorded.

### Phase 9 — Portfolio finalization

**Requirements/design references:** product acceptance checklist and portfolio value in the PRD.

Deliver:

- Sanitized demo workspace and seed data.
- Screenshots or recorded walkthrough without real credentials.
- Public repository README and setup guide.
- Architecture and API overview.
- Resume-ready project description and interview walkthrough.
- Final acceptance report with known limitations.

Validation: a new developer can follow setup documentation, run the main workflow, understand the architecture, and distinguish implemented functionality from deferred scope.

## 4. Phase tracking

Phase 0 is marked `Complete` because its workspace foundation, tooling, minimal package shell, and local CI baseline have been implemented and verified. Later phases remain `Not Started` until their deliverables have evidence in a phase handoff.

| Phase ID | Phase name                       | Dependencies            | Scope                                   | Expected deliverables                                                            | Status      |
| -------- | -------------------------------- | ----------------------- | --------------------------------------- | -------------------------------------------------------------------------------- | ----------- |
| 0        | Repository Foundation            | None                    | Monorepo and developer tooling          | Workspace packages, TypeScript, lint/format, env examples, scripts               | Complete    |
| 1        | Database, Prisma and Docker      | 0                       | Relational foundation and local runtime | Schema, migration, Prisma client, Compose DB, Dockerfiles, seed, health endpoint | Complete    |
| 2        | Authentication and Multi-Tenancy | 1                       | Identity, sessions, roles, isolation    | Auth flows, tenant middleware, invitations baseline, tests                       | Not Started |
| 3        | Frontend Foundation              | 0, 2 for session wiring | Shell, routing, design system, auth UI  | Responsive app shell, API client, query/forms setup                              | Not Started |
| 4        | Leads and Clients                | 1, 2, 3                 | Sales and customer workflow             | APIs, screens, conversion transaction, tests                                     | Not Started |
| 5        | Projects and Tasks               | 4, 3                    | Delivery workflow                       | APIs, screens, assignment, progress, tests                                       | Not Started |
| 6        | Dashboard and Settings           | 2, 4, 5                 | Visibility and workspace administration | Aggregations, dashboard, settings, invitations/deactivation                      | Not Started |
| 7        | Testing, Quality and CI          | 1–6                     | Automated confidence and CI             | Test suites, required checks, Docker verification                                | Not Started |
| 8        | Production Deployment            | 7                       | Vercel/Render/Neon release              | Secrets, migrations, hosting, smoke checks                                       | Not Started |
| 9        | Portfolio Finalization           | 8                       | Demonstration and handoff               | Demo data, screenshots, README, walkthrough, acceptance report                   | Not Started |

## 5. Definition of Done

Each phase is complete only when applicable items below are evidenced:

- Code follows the approved architecture and dependency direction.
- Required functionality and expected error states work.
- TypeScript checks pass.
- Relevant lint and formatting checks pass.
- Relevant unit/integration/smoke tests pass.
- Database changes are represented by reviewed migrations.
- No hardcoded secrets or production credentials exist.
- No cross-tenant access vulnerability is introduced.
- Docker configuration remains valid where applicable.
- Documentation and tracking status are updated.
- No unrelated feature or refactor was introduced.
- Handoff states changed files, commands run, results, known gaps, and next phase.

## 6. Agent implementation protocol

For every future implementation request, the agent follows this repeatable workflow:

### Step A — Analyze

Read [prd.md](prd.md), the relevant [design.md](design.md) sections, current phase status, and the existing implementation. Identify dependencies, affected requirements, and whether the request is in scope.

### Step B — Plan

Before editing, state the affected files, schema/migration changes, API changes, UI changes, authorization implications, and tests required. If the request would change an approved architecture decision or excluded scope, stop and request a product decision.

### Step C — Implement

Make only the selected phase's changes. Reuse existing patterns. Keep tenant context and backend authorization explicit. Do not begin an unrelated phase because a dependency is convenient to add.

### Step D — Verify

Run available lint, format check, typecheck, unit tests, integration tests, build, and Docker checks appropriate to the change. Inspect failures and rerun after fixes. For security-sensitive work, include a negative authorization or isolation test.

### Step E — Report

Summarize changed files, requirements addressed, commands and results, unresolved issues, documentation updates, and the next eligible phase. Only then update the phase status when evidence supports it.

## 7. Risks and dependencies

| Risk/dependency                       | Impact                                              | Mitigation                                                                                                                |
| ------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Database schema changes               | Incorrect relations or unsafe production migrations | Review schema and SQL, use incremental migrations, test against PostgreSQL, plan backward-compatible changes              |
| Prisma 7 compatibility                | Generator, adapter, or config examples may drift    | Pin versions, verify official docs during Phase 1, keep one consistent Prisma major version, run generation in CI         |
| Docker networking                     | API cannot reach database or startup races          | Use service names, health checks, explicit `DATABASE_URL`, and Compose smoke validation                                   |
| Cloud database credentials            | Secret leakage or failed deploys                    | Use secret stores, never commit URLs, separate pooled runtime and direct migration URLs                                   |
| Multi-tenant authorization            | High-impact data leak                               | Central RequestContext, organization-scoped repository methods, two-tenant fixtures, negative tests for every CRUD module |
| Authentication cookies across domains | Login/refresh failures or CSRF exposure             | Decide final domains early, configure CORS and cookie flags together, test production-like origins                        |
| Deployment configuration              | Works locally but not on Vercel/Render/Neon         | Document build/start commands, health checks, environment names, and run staging smoke tests                              |
| GitHub Actions secrets                | CI could access production data accidentally        | Use ephemeral test DB and synthetic secrets; prohibit production credentials in PR workflows                              |
| Migration safety                      | Data loss or incompatible releases                  | Review destructive changes, backup before production changes, use expand/contract when needed, document rollback          |
| Scope creep                           | MVP becomes an unmaintainable mini ERP              | Require every change to map to a PRD ID; reject excluded features and unneeded infrastructure                             |
| Deactivated assignments               | Orphaned work or confusing UX                       | Choose explicit reassign/unassign policy, enforce it in service transactions, test before enabling deactivation           |
| Activity volume                       | Dashboard queries or storage may grow noisily       | Record meaningful bounded events, paginate activity, index organization/time, avoid enterprise audit promises             |

## 8. Final acceptance checklist

### Product scope

- [ ] Authenticated sidebar has exactly Dashboard, Leads, Clients, Projects, Tasks, and Settings.
- [ ] Public auth flows cover register, login, logout, invitation join, expiry, and error states.
- [ ] Owner and Member permissions match the PRD matrix.
- [ ] No excluded feature appears in navigation, APIs, schema, or documentation as an MVP commitment.

### Security and tenancy

- [ ] Every user belongs to one organization in MVP.
- [ ] Every tenant-owned query is organization-scoped from server context.
- [ ] Cross-organization read, create-link, update, and delete attempts are rejected.
- [ ] Passwords are hashed; refresh tokens are opaque, hashed, rotated, revocable, and never in localStorage.
- [ ] CORS, CSRF protections, cookie flags, rate limits, and secret handling are reviewed in the final domain topology.
- [ ] Last active Owner cannot be deactivated.
- [ ] Sensitive values do not appear in logs or client bundles.

### Core workflows

- [ ] Owner can register a workspace and reach an empty dashboard.
- [ ] User can create, search, filter, update, assign, and follow up a lead.
- [ ] Won lead converts to exactly one client transactionally.
- [ ] User can create a client and view linked projects.
- [ ] User can create a project for a same-organization client and view task-based progress.
- [ ] User can create, assign, filter, update, and complete tasks.
- [ ] My Tasks and overdue filters are correct.
- [ ] Owner can rename company, invite/deactivate members, and review activity.
- [ ] Member cannot perform Owner-only administrative actions.

### Quality and operations

- [ ] Loading, empty, validation, unauthorized, not-found, conflict, and unexpected-error states are handled.
- [ ] Responsive layouts work at desktop and mobile widths.
- [ ] Keyboard navigation, focus, labels, contrast, and non-color status cues are reviewed.
- [ ] Unit and PostgreSQL integration tests pass from a clean checkout.
- [ ] CI runs lint, format check, typecheck, Prisma generation, migrations, tests, and builds.
- [ ] Docker Compose starts the local stack and waits for database health.
- [ ] Production migration process is controlled and documented.
- [ ] Vercel frontend, Render backend, and Neon database configuration is verified without claiming undeployed infrastructure.
- [ ] Health checks, backup/rollback notes, and production smoke tests are recorded.
- [ ] Public setup documentation and sanitized demo data are available.
- [ ] Known limitations and deferred decisions are documented.

## 9. Current planning decisions and open assumptions

Confirmed planning decisions:

- The product is a new independent Workspira CRM; no prior CRM code is reused.
- The MVP has two roles, one organization per user, six authenticated destinations, and a shared-schema PostgreSQL tenancy model.
- The approved stack is React/Vite/Tailwind/shadcn/ui/TanStack Query/React Hook Form/Zod on the client; Express/TypeScript/Zod/Prisma/PostgreSQL on the server; Docker, GitHub Actions, Vercel, Render, and Neon around it.
- Email invitation delivery is deferred; secure shareable links are the MVP mechanism.
- Dark mode, advanced pipeline visuals, and all exclusions in the PRD are deferred or out of scope.

Decisions to confirm during implementation before they become production contracts:

- Future Prisma upgrades beyond the verified Prisma 7.10.1 baseline, including adapter package compatibility and generated-client conventions.
- Final password-hash library/parameters and rate-limit storage strategy.
- Whether task assignees are nullable after deactivation or must be explicitly reassigned before deactivation completes.
- Final frontend/API domain arrangement and resulting cookie `SameSite`/CSRF configuration.
- Neon plan, backup retention, Render/Vercel project settings, and custom domain names.
- Exact client duplicate policy when a won lead resembles an existing client.

These are implementation choices, not permission to expand scope. Record each confirmed choice in code/configuration and update this roadmap or [design.md](design.md) when it changes an approved contract.
