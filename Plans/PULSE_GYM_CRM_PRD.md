# PULSE — Gym CRM

## Product Requirements, UX Specification & Engineering Architecture

**Version:** 1.2 — PULSE branding and portal identity  
**Status:** Ready for review and phased implementation by a coding agent  
**Source baseline:** uploaded `workspira.zip` (static inspection, 29 November 2026)  
**Product type:** multi-tenant gym management SaaS  
**Target:** responsive web application, four role-specific portals, one shared API and PostgreSQL database

> This is a replacement PRD, not an assertion that these features already exist. Requirements below are normative proposed behavior unless explicitly marked future or optional. Do not implement every phase in one large change. Read the migration rules and acceptance gates before touching code.

## 0. Agent execution contract

1. Inspect the real working tree, package lock, schema, migration history, environment and existing tests before changes. Treat this PRD as product intent; reconcile discrepancies explicitly rather than silently overriding files.
2. Preserve the `client`, `server`, `shared` npm workspaces and existing TypeScript/ESM conventions. Rebrand the product from Workspira to PULSE. Use `pulse` for new project identifiers and preserve legacy identifiers only where necessary for migration compatibility.
3. Keep React, Vite, Express, PostgreSQL, Prisma, Docker, Vitest and Supertest. Do not downgrade or upgrade existing packages without a documented compatibility reason. Add only dependencies needed for the current phase.
4. Implement a modular monolith, not four separate backends or premature microservices. Each business domain owns its routes, controller, service, repository, validation, policy, DTO and tests. Four frontend portals are access experiences, not four copies of each domain.
5. Do not introduce mock buttons, fabricated KPI values, nonfunctional controls or fake successful payment flows. Development seeds must be clearly marked and never deployed to production.
6. Do not expose secrets, password hashes, session tokens, sensitive fitness records or internal stack traces in logs or responses. Never authorize based on frontend state or a client-provided tenant header alone.
7. Each phase: produce a small plan, identify impacted files and migrations, implement, test, update API docs and README, then report completed work, commands and actual results, unresolved risks and next phase. Do not claim a test passed if it was not run.
8. Never run a destructive migration, drop a database, reset production data, delete existing user data or force-push. Use an isolated development database for migration experiments. Obtain approval for destructive operations.
9. Maintain a migration-safe, runnable baseline after every phase; prefer vertical slices from database to API to UX. All new domain routes must be protected by policy and covered by negative authorization tests.
10. If a decision is unresolved (payment provider, billing rules, data retention, existing production data), implement an adapter/interface or defer the dependency rather than inventing credentials or silently finalizing financial/legal behavior.

# 1. Current-state audit

## 1.1 Evidence from archive

The archive contains approximately 42,717 entries, including bundled dependencies and macOS metadata. The inspection excluded `node_modules`, generated build outputs and `__MACOSX` from the meaningful application inventory. There are 52 non-directory files after excluding these categories, including 18 generated Prisma source files. Source is small; the archive is not evidence of a complete CRM.

| Evidence path                                                | Observed implementation                                                                                    | Action                                                                                          |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `package.json`                                               | npm workspaces `client`, `server`, `shared`; scripts for build, format, lint, typecheck, test, CI          | Keep; verify workspace order and avoid unnecessary shared rebuilds                              |
| `client/package.json`                                        | React 19.2, Vite 7.2; no router, API query library or form library declared                                | Add routing and API/form infrastructure deliberately                                            |
| `client/src/App.tsx`                                         | Single application shell; buttons toggle Dashboard/Leads/Clients/Projects/Tasks/Settings using `useState`  | Replace with URL routing, layouts and real module pages                                         |
| `client/src/styles.css`                                      | Basic light shell, sidebar and narrow-screen navigation                                                    | Preserve clean foundation; introduce accessible tokens/components and responsive portal layouts |
| `server/package.json`                                        | Express 5.1, Prisma 7, pg adapter, dotenv                                                                  | Keep; add validation, auth, structured logging, security middleware as needed                   |
| `server/src/app.ts`                                          | JSON body limit 1 MB, disabled powered-by, GET `/api/v1/health`, JSON 404                                  | Separate app composition, health routes, centralized errors and versioned domain routers        |
| `server/src/db/prisma.ts`                                    | Lazy Prisma PostgreSQL adapter, development singleton, disconnect                                          | Validate required configuration on production startup; use injectable database client           |
| `server/src/server.ts`                                       | Port validation, listen, SIGINT/SIGTERM shutdown                                                           | Add structured startup, bounded graceful shutdown and readiness                                 |
| `server/prisma/schema.prisma`                                | Organization, User, Membership, WorkspaceInvitation, RefreshSession, Lead, Client, Project, Task, Activity | Preserve useful tenant patterns, redesign domain and ambiguous naming                           |
| `server/prisma/migrations/20261116172547_init/migration.sql` | Committed initial schema migration                                                                         | Preserve migration history; add forward migration(s)                                            |
| `server/prisma/seed.ts`                                      | One deterministic demo organization only                                                                   | Add safe development scenarios with all four roles and two isolated gyms                        |
| `server/src/app.test.ts`                                     | Three tests for healthy unconfigured API, 404, unavailable DB                                              | Retain/revise contract intentionally; expand test suites                                        |
| `server/src/database.integration.test.ts`                    | Optional DB health and seeded organization reads                                                           | Add isolated, migrated test database and business tests                                         |
| `shared/src/index.ts`                                        | App name, API version, HealthStatus only                                                                   | Add small validated cross-workspace contracts                                                   |
| `docker-compose.yml`                                         | PostgreSQL 17, API and Vite development services; migrations at startup; DB host port 55432                | Retain dev compose; verify production startup separately                                        |
| `docker/client.Dockerfile`                                   | Vite build served via nginx                                                                                | Add SPA history fallback and production API routing/config                                      |
| `docker/server.Dockerfile`                                   | Node 22, multi-stage build, prod dependencies                                                              | Verify non-root runtime, workspace resolution, separate migration job                           |
| `.env.example`                                               | Environment and local DB URLs                                                                              | Extend with validated auth, origins, storage, jobs and optional provider variables              |
| `README.md`                                                  | Points to external `../Plans/`; outdated statement about DB phase                                          | Replace product description and document current implemented status                             |

The `Membership.userId` field is currently globally unique and `User.membership` singular, limiting a user to one organization. The existing schema uses composite `(organizationId, id)` references for several relationships; this is a useful integrity pattern to preserve. `OWNER` and `MEMBER` are generic roles, not safe substitutes for platform administrator and gym member. RefreshSession and invitation models do not mean authentication is operational.

**Missing in archive:** original `Plans/` folder, CI workflow files, real domain routes, auth middleware, login, router, portal screens, payment/attendance/booking functionality. README mentions GitHub Actions but the workflow itself was not present; do not assume working CI.

**Not verified:** compilation, runtime behavior, migrations against a live database, production deployability, test pass status, security penetration or existing production data. No source changes are made by this specification.

# 2. Product definition

## 2.1 Problem and value proposition

Gym businesses need one system to manage prospects, members, gym access, membership plans, renewals, fees, trainers, training schedules, workouts and progress. Platform operators need a separate experience to provision and monitor gym tenants without routinely accessing private member data. Trainers need a scoped operational workspace, while members need a simple mobile-friendly self-service experience.

PULSE provides the complete lifecycle from gym onboarding to prospect conversion, membership activation, daily attendance, coaching, billing and retention.

## 2.2 Personas and boundaries

| Persona                       | Primary job                      | Scope                                                                                          |
| ----------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------- |
| Master Admin / Platform Admin | Operate the SaaS platform        | Platform metadata, tenant provisioning, SaaS subscription administration and support           |
| Gym Admin                     | Run a gym business               | Authorized gym tenant and permitted branches; member, staff, operations and gym financial data |
| Trainer                       | Coach assigned members           | Own schedule, assigned members and their authorized coaching data                              |
| Gym Member / Client           | Use the gym and training service | Own memberships, attendance, invoices, bookings, workouts and progress                         |

"Client" means a gym member in product UI. Use `GymMember` in code for customer records; use `TenantMembership` for a user's role association; use `MemberSubscription` for a purchased gym plan; use `PlatformSubscription` for the gym's SaaS plan. Never call all four concepts `Membership`.

## 2.3 Scope and assumptions

**MVP:** tenant setup, auth, scoped roles, branches, plans, leads, member profiles, onboarding, manual fee collection, invoices, renewal tracking, check-in/out, trainer assignments, schedules/bookings, workout plans, progress, notifications, dashboards, exports with permission, audit trail.

**Later:** online payments, automated recurring collection, self-serve SaaS billing, QR/device integration, nutrition coaching, equipment maintenance, marketing campaigns, advanced reporting, native apps, biometric devices and integrations. Each is gated; no dead controls in MVP.

**Proposed defaults pending owner review:** single frontend, single backend, shared DB with tenant isolation, a gym business can own multiple branches, users may belong to multiple gyms, invite-only gym onboarding by platform, optional member login invitation, calendar time zone per branch, currency per gym (INR initial configurable default), manual payments before provider integration, no medical diagnosis or mandatory biometrics. MVP target adult members; define guardian consent and age policy before onboarding minors. A trainer can also be a member via separately granted role. No staff portal beyond the requested four; optional front-desk permissions later inside gym admin portal, not global admin access.

## 2.4 Goals and success measures

Measure tenant onboarding completion, time to add/activate member, check-in latency, renewal completion, payment reconciliation, booking success, trainer plan completion and support incidents. Record definitions and baselines before setting business growth targets. Do not equate attendance with health outcomes. Technical goals are specified in section 16.

# 3. System overview

```mermaid
flowchart TB
  subgraph Web[React web application]
    MA[Master Admin Portal]
    GA[Gym Admin Portal]
    TR[Trainer Portal]
    ME[Member Portal]
  end
  MA --> API
  GA --> API
  TR --> API
  ME --> API
  API[Express API v1] --> AUTH[Authentication + context + permissions]
  AUTH --> MOD[Domain modules]
  MOD --> DB[(PostgreSQL / Prisma)]
  MOD --> OUT[(Outbox + job records)]
  OUT --> JOB[Worker process]
  JOB --> AD[Email / payment / storage adapters]
  AD --> EXT[External providers when enabled]
```

Deploy one React app with four nested portal layouts and lazy-loaded routes. One API is responsible for authoritative access control. A separate worker entry point may share the server package and database; no Redis or broker is required for initial low-volume PostgreSQL outbox jobs. Add Redis or dedicated queue only when workload warrants it.

**Tenant model:** Organization (retained as underlying gym business or renamed with a safe migration) is the data isolation boundary. Branch is a location inside a tenant. A branch is not a separate gym tenant. Platform admin is not a tenant role and gets no blanket business-data permission. A user authenticated in one tenant must never accidentally access another.

# 4. Access control architecture

## 4.1 Identity and context

- `User`: global normalized email identity, secure credential, lifecycle, optional phone verification.
- `PlatformRoleGrant`: separate platform-only permission assignment, e.g. PLATFORM_ADMIN; grant changes are highly privileged, audited, MFA protected.
- `TenantMembership`: user↔gym relationship, role (GYM_ADMIN, TRAINER, MEMBER), status, branch grants as needed. Allow multiple role rows via unique `(tenantId, userId, role)`; do not trust the role claimed by browser.
- `GymMember`: tenant-owned customer record, optionally linked to `User`; a walk-in can exist without online account. Unique `(tenantId,userId)` when non-null. A member record is not a role grant.
- `TrainerProfile`: tenant-owned staff record linked to active trainer membership. `TrainerAssignment`: date-bounded assignment of trainer to member and authorized branch scope.
- `BranchGrant`: restrict staff to specified branches unless explicitly granted all branches. Member access to branches is driven by purchased plan entitlements, not admin grants.
- `AuthContext`: `{ userId, sessionId, portal, tenantId?, membershipId?, role?, permissions, branchScope }` built server-side per request. Platform context and tenant context are mutually exclusive per request. One actor can switch authorized contexts; never carry a previously selected tenant's cache.

Session lifecycle, user status, tenant status and grant status are validated at request time or with short-lived/versioned cache and immediate invalidation on critical revocation. URLs identify requested tenant/branch; server resolves membership and constraints. `X-Tenant-Id` if supported is only a selector, not proof. Platform tenant-management operations use explicit target tenant IDs.

## 4.2 Permission matrix

Legend: **P** platform metadata/control only; **G** gym-wide or branch-scoped by grant; **A** assigned member or own trainer resource; **S** self; **R** read-only within indicated scope; **—** no access. Actions not listed are denied by default.

| Domain/action                           | Master admin                      | Gym admin                                                          | Trainer                                | Member                            |
| --------------------------------------- | --------------------------------- | ------------------------------------------------------------------ | -------------------------------------- | --------------------------------- |
| Create/suspend gym tenant               | P                                 | —                                                                  | —                                      | —                                 |
| SaaS subscription, platform invoices    | P                                 | R own tenant                                                       | —                                      | —                                 |
| Gym details and branches                | P operational metadata            | G edit                                                             | R permitted location                   | R available locations             |
| Invite/revoke gym admins                | P initial owner / recovery        | G with users.manage                                                | —                                      | —                                 |
| Invite/manage trainers                  | —                                 | G                                                                  | —                                      | —                                 |
| Leads, trials, conversion               | —                                 | G                                                                  | —                                      | —                                 |
| Member directory/create/edit            | —                                 | G                                                                  | A R minimal                            | S R/edit allowed fields           |
| Member login invitation                 | —                                 | G                                                                  | —                                      | accept own                        |
| Plan catalog                            | —                                 | G                                                                  | R allowed plan info                    | R visible plans                   |
| Activate/renew/freeze/cancel membership | —                                 | G                                                                  | A R entitlement status                 | S view/request                    |
| Record payment, refund, void invoice    | —                                 | G finance permission                                               | —                                      | S receipt/payment initiation only |
| Finance reports and exports             | —                                 | G finance/export permission                                        | —                                      | —                                 |
| Check-in/out                            | —                                 | G                                                                  | A R if needed for coaching             | S view; self-service later        |
| Attendance correction                   | —                                 | G with reason                                                      | —                                      | S request                         |
| Assign/reassign trainer                 | —                                 | G                                                                  | —                                      | S request                         |
| Trainer schedule and availability       | —                                 | G manage                                                           | A own availability                     | R bookable times                  |
| Book/cancel training session            | —                                 | G                                                                  | A assigned/own session                 | S eligible booking                |
| Session completion/no-show              | —                                 | G override                                                         | A own session                          | S view                            |
| Exercise catalog                        | —                                 | G curate                                                           | R/create private templates as granted  | R published assigned exercises    |
| Workout programs                        | —                                 | G limited operational metadata; coaching access separately granted | A create/publish                       | S view/log                        |
| Progress and measurements               | —                                 | G only necessary authorized data                                   | A with consent                         | S create/view                     |
| Health limitations/injury notes         | —                                 | — by default                                                       | A only explicitly authorized/consented | S manage                          |
| Announcements                           | P platform notices                | G gym notices                                                      | R / A coaching messages                | S R                               |
| Notifications                           | S own                             | S own                                                              | S own                                  | S own                             |
| Gym audit logs                          | — unless controlled support grant | G authorized admins                                                | —                                      | —                                 |
| Platform audit logs                     | P                                 | —                                                                  | —                                      | —                                 |
| Support tickets                         | P assigned tickets                | G own tenant                                                       | S submit                               | S submit                          |
| Account settings/password               | S                                 | S                                                                  | S                                      | S                                 |

Permissions are granular strings: `tenant.manage`, `tenant.suspend`, `branch.manage`, `staff.invite`, `staff.revoke`, `lead.read`, `lead.manage`, `member.read`, `member.manage`, `subscription.manage`, `finance.read`, `finance.record`, `finance.refund`, `attendance.record`, `attendance.correct`, `trainer.assign`, `schedule.manage`, `booking.manage`, `workout.publish`, `progress.read`, `progress.write`, `report.export`, `audit.read`, `support.manage`. Define typed constants and explicit role→permission mapping. A permission alone is insufficient: policies also validate tenant, branch, ownership, assignment, consent and resource state. Do not give broad finance permissions to trainers. A platform admin should use a dedicated scoped support process, not impersonate members by default.

## 4.3 Authorization behavior

| Situation                                 | API behavior              | UX                                                               |
| ----------------------------------------- | ------------------------- | ---------------------------------------------------------------- |
| Missing/expired session                   | 401                       | Refresh once or redirect to login; preserve safe return URL      |
| Valid login, wrong portal/action          | 403                       | Access denied page and authorized portal link                    |
| Resource outside tenant or assigned scope | 404 (non-disclosing)      | Generic unavailable/not found                                    |
| Tenant suspended                          | 403 `TENANT_SUSPENDED`    | Clear restriction banner; permitted billing/support actions only |
| Disabled membership                       | 403 `MEMBERSHIP_INACTIVE` | Context selector or contact admin                                |
| Invalid transition                        | 409                       | Explain current state; refetch                                   |
| Invalid payload                           | 422                       | Inline field errors                                              |

Every GET, list, count, search, export, aggregate, file download and mutation must enforce scope. For member APIs derive member ID from authorized identity, never accept arbitrary member IDs. For trainers derive trainer profile and active assignments, not arbitrary `trainerId`. Platform support access, if later implemented, must be approved, time-limited, purpose-limited and audited; do not ship unrestricted impersonation.

# 5. Global UX and navigation

## 5.1 Route map

Public: `/login`, `/forgot-password`, `/reset-password`, `/accept-invite`, `/select-context`, `/verify-email`, `/403`, `/404`.

Platform: `/platform/*`.
Gym admin: `/gym/:gymId/*`.
Trainer: `/trainer/:gymId/*`.
Member: `/member/:gymId/*`.

### Portal branding

| Portal display name | Authorization identity        | Route namespace     |
| ------------------- | ----------------------------- | ------------------- |
| Pulse Control       | Master Admin / Platform Admin | `/platform/*`       |
| Pulse Business      | Gym Admin                     | `/gym/:gymId/*`     |
| Pulse Coach         | Trainer                       | `/trainer/:gymId/*` |
| Pulse Active        | Gym Member / Client           | `/member/:gymId/*`  |

These are presentation names only; do not rename authorization roles, API routes or persisted identifiers to match marketing labels. Use PULSE as the parent product identity on login, context selection and shared application branding. Tagline: **The heartbeat of fitness management.**

Each portal owns its layout, nav config, dashboard and route guards. Shared primitives render permission-aware navigation. Use route IDs and feature definitions rather than duplicated string literals; browser refresh/deep links work. Unknown role falls back to context selection or denial. Do not create global redirect loops.

## 5.2 Login and account flows

1. User lands on login or invitation link. Email/password with labels, reveal toggle, forgot password, loading and generic credential errors. Never reveal whether email exists.
2. Server verifies credentials, account status, optional/required MFA (mandatory for platform before production) and issues session. `/auth/me` returns permitted contexts and sanitized profile.
3. If one context is eligible, route there; if multiple, display portal and gym/branch selector. Validate safe same-app return route against selected context.
4. On initial invitation, verify hashed one-time token, expiry, intended role and tenant. New user sets password; existing user authenticates and accepts association. Consume token atomically; handle expiry, already accepted, revoked and duplicate associations without duplication.
5. Password reset consumes one-time token; revoke other refresh sessions and notify. Password changes require recent authentication. Logout revokes session and clears all query caches.
6. Switching gym or role calls authenticated context endpoint, rechecks grants, refreshes scoped context, aborts pending queries, clears old tenant cache, routes to target dashboard. Never retain private search results from another gym.
7. Platform account creation only via protected bootstrap/admin workflow, no public registration. Initial credentials delivered through secure operational procedure.

## 5.3 Visual and responsive system

Use a restrained, professional SaaS style: neutral background, high-contrast graphite text, emerald green as the primary PULSE brand accent, meaningful status colors, consistent 8px-based spacing, compact dense admin tables, generous member touch targets. Choose accessible shades for text, controls and focus states; brand accent alone must not communicate status. Reuse existing typography direction. Avoid decorative gradients, unnecessary charts, glass effects, repeated cards or dashboard filler. Choose tokens for light/dark compatibility; dark mode optional after accessible light mode.

- Desktop ≥ 1024px: collapsible left sidebar, top context bar, breadcrumbs, page title/actions, content grid. Admin tables support filtering, pagination, sort and sticky useful headers.
- Tablet: collapsible drawer; responsive data lists without clipped primary actions.
- Phone: trainer/member prioritize mobile; bottom nav for frequent routes and More; admin use drawer and stacked rows. Avoid horizontal scrolling except explicitly scrollable tables/calendar.
- Page structure: header with context/title/action; filters; primary content; secondary details; feedback. A create/edit form is dedicated page for long forms, drawer/dialog for short tasks.
- Breadcrumbs include meaningful hierarchy; URL preserves filter/page state; Back returns prior list context. Details deep-link to tabs.
- Dashboard cards are computed, permission-scoped and clickable into matching lists. No fabricated data, no chart without business purpose.
- Every mutation uses disabled submit while pending, clear outcome, and retryable error; avoid double submissions. Only use optimistic updates for safe reversible actions, not finance or membership activation.

## 5.4 Accessibility and states

Target WCAG 2.2 AA design criteria; verify manually and with automated checks before claiming compliance. Semantic landmarks, headings, labels, skip link, tab order, visible focus, keyboard-accessible drawers/dialogs with focus trap and restoration, screen reader names, live status announcements, non-color status text, reduced motion, contrast, no keyboard trap, usable zoom and touch targets. Icons complement rather than replace meaningful labels. Charts have text/table alternatives.

Every list/detail page handles loading skeleton, empty with permitted CTA, no filter results with reset, permission denial, missing data, recoverable server error, network interruption and pagination. Forms preserve safe non-sensitive draft fields on validation error. Sensitive health/password/payment fields should not be stored in browser persistent storage. Destructive actions state consequence and require confirmation/reason where necessary. Unsaved editing warns before navigation. Use locale-aware dates and currency with explicit time zone for schedules.

# 6. Portal 1 — Master Admin (platform operations)

**Primary job:** provision and maintain gym tenants as SaaS customers. Never display raw member health/workout/attendance data by default.

| Route under `/platform`  | Page and UX                                                                                                               | Actions and limits                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `/dashboard`             | Active/suspended gyms, onboarding queue, platform revenue if platform invoices exist, failed jobs, recent platform events | Drill to scoped tenant list; distinguish SaaS revenue from gym fees      |
| `/gyms`                  | Search by tenant name/slug/contact, filters for lifecycle, plan and onboarding, paginated table                           | Create, open tenant, suspend/reactivate with confirmation                |
| `/gyms/new`              | Wizard: business identity → first branch → initial admin → plan/trial → review                                            | Validate uniqueness; atomically provision core records and invitation    |
| `/gyms/:id/overview`     | Identity, lifecycle, plan, branch counts, admin contacts and onboarding steps                                             | Edit operational metadata, resend invitation, status changes             |
| `/gyms/:id/subscription` | SaaS plan, billing dates, limits, invoices and history                                                                    | Manage plan/trial/manual SaaS subscription only, not gym member payments |
| `/gyms/:id/audit`        | Tenant lifecycle/platform events, masked metadata                                                                         | Read only                                                                |
| `/plans`                 | Platform plan catalog and entitlement definitions                                                                         | Create/version/retire plans; existing terms preserved                    |
| `/billing`               | SaaS invoices, receivables, payment statuses                                                                              | Manual record if enabled; online provider later                          |
| `/support`               | Ticket inbox with severity/status, tenant and assignee                                                                    | Respond, assign, resolve; no unrestricted tenant browsing                |
| `/audit`                 | Platform audit table and detail                                                                                           | Filter, inspect permitted exports                                        |
| `/settings`              | Platform users, role grants, notification templates, security, profile                                                    | MFA, session revocation, restricted grants; last-admin protection        |

### PA-01 — Provision gym

Trigger: Create Gym. Fields: gym display name, unique slug, legal name optional, owner contact/email, initial branch name/address/time zone, default currency, SaaS plan or trial, activation date. Step review shows all fields and no accidental member enrollment. On submit transaction creates tenant, primary branch, platform subscription if enabled and invitation record; outbox sends email after commit. A retry with same idempotency key returns original tenant. If delivery fails, tenant remains provisioned and a resend action is available. Dashboard shows `PROVISIONING`/onboarding incomplete until admin accepts and required setup completes. Never show temporary passwords. Audit actor and target.

### PA-02 — Suspend/reactivate gym

Admin selects active tenant, views affected capabilities, enters mandatory reason, confirms. Server changes tenant status, revokes/invalidates tenant operational contexts and audits. Preserve records, subscriptions and financial history. Block new operational writes and restricted reads; gym owner retains narrow billing/support access. Reactivation restores only otherwise valid grants and does not extend gym member subscriptions automatically. Recompute overdue statuses. No hard-delete in ordinary UI.

### PA-03 — Change platform plan

Choose versioned SaaS plan, effective date, preview entitlement changes, confirm. Reject invalid limits (e.g. plan below existing member count) or apply explicitly configured grace/read-only rules; never delete tenant data. Keep previous contract and billing history. Provider-backed changes later require verified webhook/reconciliation. Platform billing and gym member billing are distinct domains.

### PA-04 — Support

Gym admin/member/trainer opens a ticket scoped to their allowed context; platform staff sees necessary ticket details and redacted identifiers. Status OPEN → IN_PROGRESS → RESOLVED → CLOSED, reopen if policy permits. All notes classified public/internal. No medical notes or credentials in support messages. No access to tenant database through support unless a later approved scoped access flow is implemented.

# 7. Portal 2 — Gym Admin (business operations)

**Primary job:** manage members, plans, gym revenue, staff, attendance and retention. Desktop-first, responsive for front desk.

| Route under `/gym/:gymId` | UX and data                                                                                                                  | Main actions                                                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `/dashboard`              | Active members, expiring in 7/30 days, today check-ins, outstanding balance, collected revenue, today's sessions, follow-ups | Quick add member, check-in, payment, renewal, assigned follow-up |
| `/onboarding`             | First-time setup checklist and branch/plan configuration                                                                     | Complete required steps, resume                                  |
| `/branches`               | Branch cards/table, hours and status                                                                                         | Add/edit/deactivate subject to active entitlements/bookings      |
| `/leads`                  | Search/filter table; optional accessible pipeline board                                                                      | Add prospect, contact, schedule trial, mark lost, convert        |
| `/leads/:id`              | Contact, source, status, notes, trial/follow-up timeline                                                                     | Update stage; conversion wizard                                  |
| `/members`                | Member ID, name, branch, subscription status, expiry, trainer, balance                                                       | Add, search, filter, export if allowed                           |
| `/members/new`            | Multi-step registration                                                                                                      | Save draft, create and optionally enroll                         |
| `/members/:id/*`          | Tabs: Overview, Memberships, Attendance, Billing, Trainer, Sessions, Activity, Progress where authorized                     | Context-specific edits, renew, freeze, assign                    |
| `/plans`                  | Gym plan versions, price, term, branch entitlement, status                                                                   | Create/version/archive                                           |
| `/subscriptions`          | Active/upcoming/expiring/frozen/expired records                                                                              | Activate, renew, freeze, cancel, membership requests             |
| `/attendance`             | Front desk check-in search and today's log                                                                                   | Admit/reject, checkout, correction with reason                   |
| `/trainers`               | Trainer name, branch, assignment counts, schedule                                                                            | Invite, assign/reassign, deactivate                              |
| `/trainers/:id`           | Profile, assigned members, availability, calendar                                                                            | Manage assignments and schedules                                 |
| `/schedule`               | Calendar/list of PT and optional classes, capacity and trainer filters                                                       | Create slots, book, cancel, reschedule, override audited         |
| `/billing/invoices`       | Invoice number, member, due date, amount and status                                                                          | Issue, view, void where valid                                    |
| `/billing/payments`       | Receipt ledger, method, reference, allocated amounts                                                                         | Record payment/refund subject to permission                      |
| `/billing/expenses`       | Optional later expense ledger                                                                                                | Defer until expense scope approved                               |
| `/reports`                | Membership, attendance, collections, outstanding, lead conversion, trainer utilization                                       | Date/branch filter, export scoped data                           |
| `/notifications`          | In-app announcements and alerts                                                                                              | Publish gym announcement, review delivery                        |
| `/audit`                  | Gym operational audit records                                                                                                | Search/filter, redacted details                                  |
| `/settings/*`             | Business details, branches, hours, staff permissions, preferences, templates, account                                        | Manage allowed configuration; security controls                  |

### GA-01 — Initial gym setup

First accepted admin is routed to onboarding checklist. Confirm business details and time zone → configure primary branch/hours → create first membership plan → invite trainer (optional) → add first member (optional). Required steps for active tenant: verified admin, branch, required profile fields and at least one enabled plan (or allow staff to finish configuration before accepting members). Show progress derived from actual records. User can leave and resume. Dashboard remains usable with contextual empty states.

### GA-02 — Lead and trial workflow

Lead form: name, phone/email (one contact method required), source (walk-in, referral, online, other), interested plan, preferred branch, owner, notes, next follow-up; obtain appropriate contact consent. Normalize contact for duplicate detection within tenant, warn before duplicate creation, never expose other tenants. Pipeline NEW → CONTACTED → TRIAL_SCHEDULED → TRIAL_COMPLETED → CONVERTED or LOST; allow explicitly defined skip paths (e.g. walk-in directly converted); reopen LOST only with reason. Follow-ups have due date, assignee, complete/reschedule action and activity log. Trial booking must respect branch and slot rules. Conversion previews existing matching member or new member; atomically link lead, create customer if required and optional pending subscription. Retrying cannot create duplicate member. Lost requires reason; won metric uses actual conversion, not manual label.

### GA-03 — Add member and enroll

1. Personal: full name, verified contact if account invitation, optional DOB, emergency contact with consent. Member ID generated server-side, unique per tenant. Avoid collecting unnecessary health fields.
2. Gym: primary branch, join date, lead source; existing member duplicate check.
3. Plan: select active version, start date, derived expiry, entitlement summary, amount/currency, optional authorized discount.
4. Billing: review invoice, record full/partial/no payment according to gym policy; payment method CASH, BANK_TRANSFER, UPI_MANUAL, OTHER. Require valid amount, reference when appropriate, confirmation that staff actually received funds. Do not capture card data.
5. Coaching: optionally assign eligible trainer and preferred schedule.
6. Review consent/terms and invitation; submit. Server creates member, subscription, invoice, optional payment allocation, assignment and audit in a transaction; email via outbox. No payment provider side effect inside DB transaction.
7. Success page includes member ID, entitlement status, receipt/invoice, invitation status and next actions. If payment incomplete, use PENDING_PAYMENT unless policy expressly allows credit/partial activation. Recoverable failure preserves draft; no duplicate billing on retries.

### GA-04 — Create/version membership plan

Fields: name, description, term unit and quantity, price in minor currency units, currency, allowed branches or all, access hours (optional), included PT credits, activation/payment policy, freeze policy and status. Validate nonnegative price, positive duration, valid credit counts and branch scope. Publish version; editing price or entitlements creates new version and does not mutate previous purchases. Archived versions remain readable for history. Prevent selling inactive version. Preview calendar end-date policy. No automatic tax logic unless configured and validated for deployment jurisdiction.

### GA-05 — Membership renewal, freeze, cancellation

Renewal detail shows current coverage and outstanding dues. Select plan/version and effective date; default renewal starts at prior end-exclusive date for unexpired membership or today for expired membership. Prevent overlapping coverage of same entitlement unless a deliberate add-on policy exists. Renew creates new subscription/invoice, never rewrites old historical purchase. If full payment required, pending renewal activates once invoice paid. Allow scheduled future subscriptions. Freeze form: reason, dates, policy eligibility and expiry impact preview. Freeze history retained, date ranges nonoverlapping; prohibit access while frozen. Unfreeze validates actual freeze days and deterministic extension policy. Cancellation shows end date, remaining entitlement, outstanding balance and refund policy; finance refund separate. Audit changes, notify member and revalidate future bookings. No arbitrary editing dates to falsify attendance or invoice history.

### GA-06 — Front-desk attendance

Select branch; search by member ID/name/contact or future QR scanner. Result displays minimal identity, current entitlement, permitted branch, expiry, and last check-in. Admit only if tenant/branch active, member enabled, valid access entitlement, not frozen, within allowed access window and no open attendance session. Record check-in server time (UTC), branch, source MANUAL and staff actor. Concurrent duplicate submissions return existing result or 409, not two sessions. Display clear rejection reason and safe remedy (renew, resolve balance, contact admin) without logging excessive data. Checkout closes open session; duration derived. Correction requires privilege, reason and old/new values; preserve event audit, no silent edits. MVP does not claim to operate physical door hardware. Optional controlled override only after explicit policy approval.

### GA-07 — Trainers and assignments

Invite trainer via email → record specialization, branch availability and status → trainer accepts and completes profile. Select member and eligible trainer, date range, primary/secondary role (MVP one active primary), schedule preferences. Validate both same tenant, active, compatible branch, trainer capacity if configured. Reassignment closes prior assignment and creates new; immediately revoke old trainer access to newly unassigned private records unless explicit historical access policy exists (default deny). Trainer deactivation previews assignments and future sessions; reassign or cancel; revoke trainer context. Member subscriptions remain intact.

### GA-08 — Finance workflow

Admin opens due invoice; amount, paid, balance, currency and history read from server. Record amount/method/reference/received date and confirm. Server locks invoice or uses serializable transaction, checks remaining balance, posts payment and allocation, updates derived invoice status and activates related eligible subscription if payment policy met. Duplicate idempotency key returns same receipt; changed payload with same key conflicts. Refund references original payment, amount ≤ refundable amount, reason and permission; record separate reversal/refund event and update balances/status. Posted invoices are immutable except permitted lifecycle actions; void only when valid, otherwise credit/reversal. Receipt/invoice numbers unique per tenant, assigned concurrency-safe; no hard delete. Exports include only authorized branches and relevant columns. Collection is net settled payments minus settled refunds within period; invoice totals are not collection revenue. Pending/failed payments excluded.

### GA-09 — Calendar and reporting

Calendar filters branch, trainer, date, service; list alternative accessible. Create one-off training slot with time zone, duration, type, capacity, booking cutoff and cancellation policy; recurring slots later or bounded expansion. Prevent trainer overlap and overcapacity transactionally. Reschedule shows affected members, sends notifications and preserves history. Reporting dates use tenant/branch time zone, explicit currency and metric definitions. Downloads use scoped server-side query and authorization, asynchronous export for large data, expiry and audited access. Do not join health fields into finance exports.

# 8. Portal 3 — Trainer

**Primary job:** prepare training, manage availability, conduct sessions and track assigned members. Mobile-friendly, low-friction during workouts.

| Route under `/trainer/:gymId` | Page and UX                                                                            | Actions                                                      |
| ----------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `/dashboard`                  | Today sessions, assigned members, pending workout reviews, next appointment            | Open session/member, start plan                              |
| `/members`                    | Only currently assigned members, search/filter                                         | Open scoped profile                                          |
| `/members/:id`                | Coaching overview, goal, plan, authorized limitations, progress and attendance summary | Draft workout, record progress, coaching note within consent |
| `/calendar`                   | Own sessions and availability; day/week/list                                           | Set availability, request/perform permitted reschedule       |
| `/sessions/:id`               | Session detail, member, location, scheduled time, plan                                 | Start/complete/no-show, notes                                |
| `/workouts`                   | Own templates and assigned programs                                                    | Create, duplicate, edit draft, publish                       |
| `/workouts/:id/edit`          | Workout builder with exercise/day editor                                               | Validate, preview, publish version                           |
| `/progress`                   | Assigned member trend/measurement and reviews                                          | Add observation with attribution                             |
| `/notifications`              | Coaching updates and gym notices                                                       | Mark read                                                    |
| `/profile`                    | Own profile, specialties, availability, settings                                       | Update allowed fields; branch/role via admin                 |

### TR-01 — First login

Accept invitation, verify identity, set password, select trainer context. Confirm profile and availability, view assignment list. No member directory access until assignment active; empty dashboard explains awaiting gym admin assignment.

### TR-02 — Assigned member detail

Open assigned member → review goals, entitlement summary, latest workouts and shared measurements. Explicitly show source (member-reported or trainer-measured) and dates. Health limitations only if recorded with relevant consent and trainer authorized. No invoices, payment amounts, unrelated members or lead data. Revoked assignment removes access immediately, including cached screens after refetch/revocation event. Contact through approved channels only.

### TR-03 — Build workout program

1. Choose assigned member, goal, duration and start date; select own template or blank.
2. Define training days and rest days; add exercise from approved catalog, order, sets, reps range, duration, load unit, rest time and instructions. Optional alternatives; avoid requiring weight for bodyweight exercises.
3. Validate positive sets/reps/time where applicable, dates, units, and no empty workout day unless rest day. Provide keyboard reorder controls.
4. Save private draft, preview member view, publish version. Server verifies current assignment and version number, creates immutable published snapshot, records effective dates and notifies member.
5. Editing published program creates new version; historical member workout logs remain linked to original version. Trainer can retire future program, not erase completed history. Avoid unsafe automatic medical or nutrition advice.

### TR-04 — Conduct training session

Open own scheduled booking; check member eligibility and trainer assignment if private PT. Start only within configured window or admin-approved exception; update IN_PROGRESS → COMPLETED with actual start/end, optional coaching notes and completed exercises. Consume reserved PT credit only according to defined completion/no-show policy; do so once in same transaction. Trainer can mark NO_SHOW after allowed time. Cancellation requires reason and returns/reconciles reserved credits based on policy. Cannot mark unrelated session complete or backdate silently. Member sees updated status and shared notes, not private internal notes.

### TR-05 — Progress

Select assigned member, choose metric (body weight, circumference, exercise performance, member goal) and unit; record date, value and source; validate sensible positive values without unsupported health judgments. Consent-required records are gated. Display chronological series with table alternative, edit/correct with history; member can see own records and request correction. Notes distinguish shareable versus restricted coaching notes. No ranking members by body shape or publicly exposing private measurements.

# 9. Portal 4 — Member (client)

**Primary job:** know membership status, access gym, book training and follow workouts. Mobile-first design with desktop compatibility.

| Route under `/member/:gymId` | Page and UX                                                                      | Actions                                              |
| ---------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `/home`                      | Membership status and expiry, next booking, today's workout, unread notice       | Open membership, schedule, workout                   |
| `/membership`                | Plan, branch entitlement, remaining days, credits, status, renewal/freeze policy | Request renewal/freeze/cancel; online payment later  |
| `/plans`                     | Visible gym plan options and benefits                                            | Request plan/renewal; no direct grant                |
| `/attendance`                | Own check-in history and dates                                                   | Report discrepancy; QR pass later                    |
| `/schedule`                  | Eligible slots, calendar/list, trainer, capacity and cutoff                      | Book/cancel/reschedule within policy                 |
| `/bookings/:id`              | Own booking, branch, trainer, cancellation terms                                 | Cancel if eligible                                   |
| `/workouts`                  | Assigned published program, day selection, workout history                       | Start/log workout, mark complete                     |
| `/workouts/:id`              | Exercise details, sets, reps, rest, logging controls                             | Save set/finish, resume                              |
| `/progress`                  | Own measurements and workout trends                                              | Add self-reported progress, correction request       |
| `/trainer`                   | Assigned trainer, shared profile and availability                                | Request session or reassignment                      |
| `/billing`                   | Own invoices, payment status, receipts                                           | Download receipt, initiate configured checkout later |
| `/notifications`             | Expiry reminders, booking updates, program notices                               | Mark read/preferences                                |
| `/profile`                   | Own contact, preferences, consent, account security                              | Edit permitted profile; verify changed email/phone   |
| `/support`                   | Own requests and statuses                                                        | Raise ticket/attendance correction/renewal request   |

### ME-01 — Member activation

Gym creates customer record and invites member. Member opens link, verifies account or links existing identity, accepts gym membership context and terms/consent. Show pending payment/active state accurately; account activation is separate from gym access activation. If invited to two gyms, choose correct context. No public lookup by member ID. Member can view own historical invoices even if membership expired, subject to active account/tenant policy.

### ME-02 — Membership and renewal

Home displays status, precise coverage dates, eligible branches and expiry warning based on server calculation. Membership page shows price snapshot, remaining credits and policy. Member selects request renewal, desired plan/start date, sees estimate and submits. Admin queue receives request; no entitlement change until approved and appropriate payment recorded. Duplicate open request blocked. If online payments later enabled, backend creates order and verified callback/webhook confirms payment; a browser success page is not evidence of settlement. Freeze/cancel requests show approval timeline and consequences; no unapproved state change.

### ME-03 — Book training

Select eligible branch/date, available PT slots/classes, trainer and remaining capacity. Show exact start/end, local time zone, credit cost and cancellation policy. Confirm → server checks membership coverage at session time, entitlements, assignment/slot eligibility, cutoff, overlap, credit availability and capacity under concurrency control. On success show booking detail and confirmation. On capacity race show 409, refresh alternatives. Cancel within policy releases reservation/credit exactly once; late cancellation may consume credit only under configured terms. Reschedule is atomic reserve-new/release-old or fails without losing original reservation. Waitlist deferred.

### ME-04 — Workout logging

Open today's published program, exercise details and trainer instructions. Start session, log actual reps/load/unit/duration and optional exertion, mark set complete, rest timer optional, finish. Save progress incrementally using idempotent upsert keyed to session/exercise/set. If connection fails, show unsaved state and retry; offline storage of sensitive data not enabled by default. Completion records actual results, not prescribed values; partial workout allowed. Trainer sees logs only with active assignment and authorization. Editing previous entries follows correction/audit policy.

### ME-05 — Attendance and billing

Attendance list shows own branch, check-in/out and duration. Dispute action creates ticket with record and reason; no direct timestamp edits. Billing shows invoices, due status, receipts, payment/refund timeline; download via authenticated endpoint, no public static file link. Financial history read-only. If subscription expires, home highlights renewal rather than pretending gym access remains active.

# 10. Shared domain rules, lifecycle and concurrency

All timestamps UTC in storage; use IANA time zone per branch for calendar and display. Membership coverage uses local calendar dates `[startDate, endDateExclusive)` plus explicit access-time zone rule; select plan business zone at purchase and persist it. Use fixed day/month terms with documented calendar arithmetic (month-end clamp), never assume every month is 30 days. Display inclusive last-access date clearly. Evaluate access using actual time and entitlements, not only a nightly status job. DST-aware schedule conversion; reject ambiguous/nonexistent times or require explicit offset.

| Aggregate           | States / transition rules                                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Tenant              | PROVISIONING → ACTIVE ↔ SUSPENDED; ARCHIVED terminal via approved retention policy                                                |
| User                | INVITED (if modeled) → ACTIVE ↔ DISABLED; credentials independent of tenant grants                                                |
| Tenant grant        | INVITED/PENDING → ACTIVE → REVOKED; reinvite explicitly; disabled user cannot use active grant                                    |
| Lead                | NEW → CONTACTED → TRIAL_SCHEDULED → TRIAL_COMPLETED → CONVERTED; LOST/reopen by explicit transition; documented skips             |
| Gym member profile  | ACTIVE ↔ INACTIVE; profile active does not imply paid subscription                                                                |
| Member subscription | PENDING_PAYMENT → SCHEDULED/ACTIVE; ACTIVE ↔ FROZEN; EXPIRED, CANCELLED terminal; future activation job + on-read effective state |
| Invoice             | DRAFT → ISSUED → PARTIALLY_PAID → PAID; VOID only valid with no effective allocations; OVERDUE derived from date/balance          |
| Payment             | PENDING → SETTLED/FAILED; refund rows track partial/full refund; never mark settled by untrusted client                           |
| Booking             | CONFIRMED → IN_PROGRESS → COMPLETED; CANCELLED/NO_SHOW per policy; no double consumption                                          |
| Workout program     | DRAFT → PUBLISHED → RETIRED; published versions immutable                                                                         |
| Attendance          | OPEN → CLOSED; corrections recorded separately                                                                                    |
| Member request      | OPEN → APPROVED/REJECTED/CANCELLED; approval references actual operation                                                          |
| Outbox job          | PENDING → PROCESSING → SENT; RETRY with next attempt → DEAD after bounded attempts                                                |

## 10.1 Transactions and invariants

- Tenant creation + initial branch + invitation + audit + outbox is atomic.
- Lead conversion, member onboarding, invoice/allocations, renewal, freeze and assignment require service-level transaction orchestration. Repository methods accept transaction client; no hidden nested transactions.
- Concurrent invoice payments must not over-allocate. Use row lock or serializable transaction with bounded retry for serialization conflicts. Money stored as integer minor units (BigInt or checked safe integer with range), currency ISO code; serialize BigInt as decimal string or explicit contract, never JS float for money. Check all invoice/payment currencies match; no silent cross-currency totals.
- Check-in uniqueness: PostgreSQL partial unique index `(tenant_id, member_id) WHERE checked_out_at IS NULL`; migration SQL if ORM schema cannot express it. Decide whether simultaneous visits across branches are disallowed (default yes). Check-out must update only open row.
- Trainer time conflicts: enforce through transaction/locking or PostgreSQL exclusion constraint for actual overlapping ranges; bookings capacity via locked slot row/atomic counter and checked reservations. Member overlapping bookings prohibited; credit reserve/consume/release ledger with unique event key. Do not rely on a precheck alone.
- One active primary trainer assignment per member enforced with partial unique/exclusion depending on effective dates; no overlap. Plan subscription overlaps likewise use range checks with concurrency-safe transaction.
- Idempotency records scoped by actor + tenant/platform + operation + key, include request hash and stored result reference; do not reuse key for changed payload; expiry policy must not break unique payment references.
- Audit and outbox events written with state change; external email/payment calls happen outside DB transaction. Worker retries with dedupe and bounded backoff. At-least-once delivery assumed, consumers idempotent.
- Use optimistic concurrency `version` or `updatedAt` precondition on editable records; return 409 on stale edits.
- Prefer deactivate/archive over delete for business data; retention/purge requires approved policy. No cascade deletion of financial history.

# 11. Data model blueprint (target)

Prisma schema is not supplied as copy-paste migration because current DB history and live data are unverified. The following is the domain contract. Use UUID PKs, createdAt/updatedAt, tenantId where scoped, optional actor IDs, explicit enums, FK constraints and indexes. Tenant-scoped records should expose unique `(tenantId,id)` and reference related records through composite keys so cross-tenant associations cannot be inserted accidentally.

| Model                           | Main fields / relationship                                                                                                                  | Integrity / key indexes                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Organization (Gym tenant)       | id, slug, name, legalName?, status, currency, timeZone, settingsVersion                                                                     | unique slug; status                                                                      |
| Branch                          | tenantId, name, code, address, timeZone, status, openingHours                                                                               | unique tenant/code; tenant/status                                                        |
| User                            | emailNormalized, passwordHash, name, status, verifiedAt, authVersion                                                                        | unique normalized email                                                                  |
| PlatformRoleGrant               | userId, role, status, grantedBy                                                                                                             | unique user/role                                                                         |
| TenantMembership                | tenantId, userId, role, status, permissionVersion, allBranches                                                                              | unique tenant/user/role; tenant/status                                                   |
| BranchGrant                     | tenantId, membershipId, branchId                                                                                                            | unique membership/branch; composite FKs                                                  |
| Invitation                      | tenantId, role, emailNormalized, invitedBy, tokenHash, expiresAt, status                                                                    | unique tokenHash; tenant/email/status                                                    |
| RefreshSession                  | userId, familyId, tokenHash, expiry, revokedAt, replacedById, lastUsedAt                                                                    | unique tokenHash; user/expiry; family                                                    |
| PasswordResetToken              | userId, tokenHash, expiresAt, consumedAt                                                                                                    | unique tokenHash; expiry                                                                 |
| GymMember                       | tenantId, userId?, memberCode, primaryBranchId, name, contact, joinedOn, status, version                                                    | unique tenant/code and tenant/userId when set; tenant/branch/status                      |
| MemberConsent                   | tenantId, memberId, purpose, policyVersion, grantedAt, withdrawnAt                                                                          | tenant/member/purpose                                                                    |
| TrainerProfile                  | tenantId, membershipId, bio, specialties, status                                                                                            | unique tenant/membershipId                                                               |
| TrainerAssignment               | tenantId, trainerId, memberId, branchId, type, effectiveFrom/To, status                                                                     | tenant/trainer/status, tenant/member/status; no overlapping primary                      |
| Lead                            | tenantId, branchId, name, contact, source, status, assigneeMembershipId?, convertedMemberId?                                                | tenant/status; follow-up; conversion unique if one source lead                           |
| LeadFollowUp                    | tenantId, leadId, assigneeId, dueAt, status, note                                                                                           | tenant/assignee/dueAt                                                                    |
| GymPlan                         | tenantId, name, status, currentVersionId?                                                                                                   | tenant/status                                                                            |
| GymPlanVersion                  | tenantId, planId, version, termUnit/quantity, priceMinor, currency, rulesSnapshot, effectiveAt                                              | unique tenant/plan/version; immutable after publication                                  |
| PlanBranchEntitlement           | tenantId, planVersionId, branchId                                                                                                           | unique version/branch; explicit allBranches flag                                         |
| MemberSubscription              | tenantId, memberId, planVersionId, startDate, endDateExclusive, timeZone, status, priceSnapshot, currency, previousId?, version             | tenant/member/status; tenant/endDate/status; interval rules                              |
| SubscriptionFreeze              | tenantId, subscriptionId, startDate/endExclusive, reason, extensionDays, status                                                             | tenant/subscription; nonoverlap                                                          |
| MemberRequest                   | tenantId, memberId, type, requestedPayload, status, resolvedBy, relatedEntityId                                                             | tenant/status/createdAt                                                                  |
| Invoice                         | tenantId, memberId, subscriptionId?, invoiceNumber, currency, subtotalMinor, discountMinor, taxMinor, totalMinor, issuedAt, dueDate, status | unique tenant/number; tenant/member/status; due date                                     |
| InvoiceLine                     | tenantId, invoiceId, description, quantity, unitPriceMinor, totalMinor, tax snapshot                                                        | tenant/invoice                                                                           |
| Payment                         | tenantId, memberId, amountMinor, currency, method, status, providerRef?, receivedAt, recordedBy                                             | unique provider/reference as applicable; tenant/member/date                              |
| PaymentAllocation               | tenantId, paymentId, invoiceId, amountMinor                                                                                                 | tenant/invoice and payment; bounds                                                       |
| Refund                          | tenantId, paymentId, amountMinor, status, reason, refundedAt, providerRef?                                                                  | tenant/payment; idempotency/provider unique                                              |
| RefundAllocation                | tenantId, refundId, originalAllocationId, amountMinor                                                                                       | tenant/refund; cumulative allocation bounds                                              |
| AttendanceSession               | tenantId, memberId, branchId, checkInAt, checkOutAt?, source, recordedBy                                                                    | partial unique open member; tenant/branch/checkInAt                                      |
| AttendanceCorrection            | tenantId, attendanceId, before/after, reason, actorId                                                                                       | tenant/attendance                                                                        |
| TrainerAvailability             | tenantId, trainerId, branchId, weekday/date, local time range, zone                                                                         | tenant/trainer                                                                           |
| TrainingSlot                    | tenantId, branchId, trainerId, type, startsAt, endsAt, capacity, status, policySnapshot                                                     | tenant/branch/time, tenant/trainer/time                                                  |
| Booking                         | tenantId, slotId, memberId, status, reservedCredits, actualStart/End, version                                                               | slot/member active uniqueness; tenant/member/status                                      |
| CreditLedger                    | tenantId, subscriptionId, bookingId?, eventKey, type, quantity, at                                                                          | unique tenant/eventKey; balance invariants                                               |
| Exercise                        | tenantId? for tenant custom exercise, name, instructions, muscleGroup, equipment, status                                                    | platform catalog separate read-only or explicit nullable global model; no tenant leakage |
| WorkoutTemplate                 | tenantId, trainerId, name, definition                                                                                                       | tenant/trainer                                                                           |
| WorkoutProgram                  | tenantId, memberId, trainerId, status, currentVersionId                                                                                     | tenant/member/status                                                                     |
| WorkoutProgramVersion           | tenantId, programId, version, startDate, endDate, status                                                                                    | unique tenant/program/version                                                            |
| WorkoutDay                      | tenantId, programVersionId, dayIndex, isRestDay                                                                                             | unique version/dayIndex                                                                  |
| WorkoutExercise                 | tenantId, dayId, exerciseId, position, sets/reps, duration, load/unit, restSeconds, notes                                                   | unique day/position                                                                      |
| WorkoutLog                      | tenantId, memberId, programVersionId, dayId, startedAt, finishedAt?, status                                                                 | tenant/member/date                                                                       |
| WorkoutSetLog                   | tenantId, workoutLogId, workoutExerciseId, setIndex, actualReps, load, duration                                                             | unique log/exercise/setIndex                                                             |
| ProgressEntry                   | tenantId, memberId, actorId, metric, value decimal, unit, measuredAt, visibility, source                                                    | tenant/member/metric/date                                                                |
| CoachingNote                    | tenantId, memberId, trainerId, text, visibility, consentPurpose?                                                                            | tenant/member/trainer; private access policy                                             |
| Notification                    | tenantId? explicit platform context, recipientUserId, type, title, body, readAt, safeTarget                                                 | recipient/context/readAt                                                                 |
| Announcement                    | tenantId?, authorId, audience, branchId?, status, publishedAt                                                                               | tenant/status                                                                            |
| PlatformPlanVersion             | planId, version, price/currency, entitlements, status                                                                                       | plan/version                                                                             |
| PlatformSubscription            | tenantId, platformPlanVersionId, billing period, status                                                                                     | tenant/status                                                                            |
| PlatformInvoice/PlatformPayment | tenantId, separate platform ledger fields                                                                                                   | unique platform invoice/reference; separate from gym finance                             |
| SupportTicket / TicketMessage   | tenantId?, reporterId, status, assignedPlatformUserId?, visibility, text                                                                    | tenant/status; reporter                                                                  |
| TenantAuditEvent                | tenantId, actorUserId, role, action, entityType/id, sanitized diff, reason, requestId, occurredAt                                           | tenant/time; tenant/entity                                                               |
| PlatformAuditEvent              | actorId, targetTenantId?, action, sanitized diff, requestId, occurredAt                                                                     | time, targetTenant/time                                                                  |
| OutboxEvent                     | tenantId?, eventKey, eventType, minimal payload, status, attempts, availableAt, lockedUntil                                                 | unique eventKey; status/availableAt                                                      |
| IdempotencyRecord               | scopeKey, actorId, operation, key, requestHash, resultRef, expiresAt                                                                        | unique scope/actor/operation/key                                                         |
| FileAsset (later if needed)     | tenantId, ownerId, objectKey, classification, mime, bytes, status                                                                           | tenant/owner; unique objectKey                                                           |

Do not use nullable tenant IDs as a shortcut for shared tenant data. Global catalogs and platform metadata need explicit ownership rules. Prefer separate tables when ambiguity risks data leaks (platform audit and finance, global exercise catalog). Sensitive coaching records should be separate from general member profile so response DTOs and access can be tightly scoped. No secrets in JSON metadata. JSON is acceptable for immutable policy snapshots, not as replacement for relational core data.

### 11.1 Key relationships

```mermaid
erDiagram
  ORGANIZATION ||--o{ BRANCH : contains
  ORGANIZATION ||--o{ TENANT_MEMBERSHIP : grants
  USER ||--o{ TENANT_MEMBERSHIP : holds
  ORGANIZATION ||--o{ GYM_MEMBER : owns
  USER o|--o{ GYM_MEMBER : links
  TENANT_MEMBERSHIP ||--o| TRAINER_PROFILE : defines
  TRAINER_PROFILE ||--o{ TRAINER_ASSIGNMENT : receives
  GYM_MEMBER ||--o{ TRAINER_ASSIGNMENT : has
  GYM_PLAN ||--o{ GYM_PLAN_VERSION : versions
  GYM_PLAN_VERSION ||--o{ MEMBER_SUBSCRIPTION : sold_as
  GYM_MEMBER ||--o{ MEMBER_SUBSCRIPTION : purchases
  GYM_MEMBER ||--o{ INVOICE : billed
  INVOICE ||--o{ PAYMENT_ALLOCATION : allocated
  PAYMENT ||--o{ PAYMENT_ALLOCATION : funds
  GYM_MEMBER ||--o{ ATTENDANCE_SESSION : visits
  TRAINER_PROFILE ||--o{ TRAINING_SLOT : hosts
  TRAINING_SLOT ||--o{ BOOKING : accepts
  GYM_MEMBER ||--o{ BOOKING : reserves
  GYM_MEMBER ||--o{ WORKOUT_PROGRAM : follows
  WORKOUT_PROGRAM ||--o{ WORKOUT_PROGRAM_VERSION : versions
  WORKOUT_PROGRAM_VERSION ||--o{ WORKOUT_LOG : recorded_against
```

# 12. Backend industrial architecture

## 12.1 Repository layout

```text
pulse/
├── client/
├── server/
│   ├── prisma/
│   │   ├── schema.prisma
│   │   ├── migrations/
│   │   └── seed.ts
│   ├── src/
│   │   ├── app.ts                    # createApp(dependencies), no listen()
│   │   ├── server.ts                 # startup, readiness, shutdown
│   │   ├── worker.ts                 # job process entry (when needed)
│   │   ├── config/
│   │   │   ├── env.ts
│   │   │   ├── logger.ts
│   │   │   └── security.ts
│   │   ├── db/
│   │   │   ├── prisma.ts
│   │   │   └── transaction.ts
│   │   ├── generated/prisma/         # generated; never hand edit
│   │   ├── routes/
│   │   │   └── v1.routes.ts          # compose public/platform/tenant routers
│   │   ├── middleware/
│   │   │   ├── request-id.middleware.ts
│   │   │   ├── authenticate.middleware.ts
│   │   │   ├── context.middleware.ts
│   │   │   ├── authorize.middleware.ts
│   │   │   ├── validate.middleware.ts
│   │   │   ├── rate-limit.middleware.ts
│   │   │   ├── not-found.middleware.ts
│   │   │   └── error.middleware.ts
│   │   ├── common/
│   │   │   ├── errors/{app-error,prisma-error-map}.ts
│   │   │   ├── http/{response,pagination}.ts
│   │   │   ├── security/{permissions,token,redaction}.ts
│   │   │   ├── types/{auth-context,express}.ts
│   │   │   └── utils/{money,dates,idempotency}.ts
│   │   ├── modules/
│   │   │   ├── health/
│   │   │   ├── auth/
│   │   │   ├── users/
│   │   │   ├── platform/
│   │   │   ├── tenants/
│   │   │   ├── branches/
│   │   │   ├── staff/
│   │   │   ├── invitations/
│   │   │   ├── leads/
│   │   │   ├── members/
│   │   │   ├── plans/
│   │   │   ├── subscriptions/
│   │   │   ├── invoices/
│   │   │   ├── payments/
│   │   │   ├── attendance/
│   │   │   ├── trainers/
│   │   │   ├── assignments/
│   │   │   ├── schedules/
│   │   │   ├── bookings/
│   │   │   ├── credits/
│   │   │   ├── exercises/
│   │   │   ├── workouts/
│   │   │   ├── progress/
│   │   │   ├── member-requests/
│   │   │   ├── notifications/
│   │   │   ├── reports/
│   │   │   ├── platform-billing/
│   │   │   ├── support/
│   │   │   ├── audit/
│   │   │   └── outbox/
│   │   ├── integrations/
│   │   │   ├── email/{email.port,email.adapter}.ts
│   │   │   ├── payments/{payment.port,manual.adapter}.ts
│   │   │   └── storage/{storage.port,storage.adapter}.ts
│   │   └── jobs/
│   │       ├── outbox.job.ts
│   │       ├── renewal-reminder.job.ts
│   │       └── subscription-lifecycle.job.ts
│   ├── tests/
│   │   ├── integration/
│   │   ├── authorization/
│   │   ├── fixtures/
│   │   └── setup.ts
│   ├── prisma.config.ts
│   ├── package.json
│   └── tsconfig.json
├── shared/
│   └── src/
│       ├── index.ts
│       ├── contracts/
│       ├── permissions/
│       └── constants/
├── docker/
│   ├── client.Dockerfile
│   ├── server.Dockerfile
│   └── nginx.conf
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── API.md
│   ├── openapi.yaml
│   ├── RBAC.md
│   ├── RUNBOOK.md
│   └── adr/
├── .github/workflows/ci.yml
├── .env.example
├── docker-compose.yml
├── package.json
├── package-lock.json
└── README.md
```

Brace notation above represents separate files. Create modules only when implementing their phase. Internal-only modules (credits/outbox, for example) do not need public CRUD routes. Do not create empty placeholder files just to match the tree. Each domain's controllers may expose role-specific handlers/DTOs in a single module; avoid copies under portal folders.

## 12.2 Standard module structure

```text
modules/members/
├── member.routes.ts             # router declarations + middleware
├── member.controller.ts         # HTTP adapter, try/catch, next(error)
├── member.service.ts            # use cases, transactions and business rules
├── member.repository.ts         # Prisma queries, mandatory tenant context
├── member.policy.ts             # resource-level permissions
├── member.validation.ts         # body, params, query schemas
├── member.dto.ts                # explicit response projections
├── member.types.ts              # internal domain types, if required
├── member.service.test.ts
└── index.ts                     # explicit public module exports
```

**Dependency direction:** route → middleware/controller → service → repository → Prisma. Controller must not query Prisma. Repository must not depend on Express `Request`/`Response`. Service must not issue HTTP responses. Cross-module actions call narrow public services/use-case interfaces (e.g. member enrollment orchestrates subscription and billing); no circular imports or reach into another module's private repository. Compose dependencies explicitly in app/module factories; inject repository and adapters for tests. DTOs explicitly whitelist public fields. Shared contains contracts and constants only, no Prisma, secrets, HTTP handlers or Node-only code imported into frontend.

## 12.3 Request execution

```mermaid
flowchart LR
  REQ[Request] --> M[Request ID / security / parsing]
  M --> A[Authenticate]
  A --> C[Resolve tenant + role context]
  C --> P[Permission check]
  P --> V[Validate params / query / body]
  V --> CT[Controller]
  CT --> S[Service + resource policy]
  S --> R[Scoped repository]
  R --> DB[(PostgreSQL)]
  S --> DTO[Safe DTO]
  DTO --> RESP[Response]
  CT -. next error .-> E[Central error handler]
  M -. error .-> E
```

Use Express router factory, route-level permission middleware and service-level resource checks. Public login/reset routes are rate-limited and do not use tenant authorization; health endpoints minimal. Validate route params before resolving if needed, and always validate before business use. Error middleware registered last; handle malformed JSON, oversized body, Prisma known errors, unhandled errors and correlation IDs. Express 5 supports rejected async handler forwarding; explicit controller try/catch requested by owner is also acceptable. Choose one consistent pattern; do not wrap every repository function in redundant catch. Catch only to translate known errors, add useful context, cleanup or forward once; never swallow exceptions or send multiple responses.

### 12.4 Illustrative TypeScript implementation pattern

These are target snippets, not code verified against current repository. Define imports and typed dependencies when implementing the actual module.

```ts
// member.routes.ts
export function createMemberRouter(deps: MemberDependencies) {
  const router = Router({ mergeParams: true });
  const controller = createMemberController(deps.memberService);

  router.post(
    "/",
    authenticate,
    resolveTenantContext,
    requirePermission("member.manage"),
    validate(createMemberSchema),
    controller.create,
  );
  return router;
}

// member.controller.ts
export function createMemberController(service: MemberService) {
  return {
    async create(req: Request, res: Response, next: NextFunction) {
      try {
        const ctx = requireTenantAuthContext(req);
        const input = getValidatedBody<CreateMemberInput>(req);
        const member = await service.create(ctx, input);
        res.status(201).json({ data: member });
      } catch (error) {
        next(error);
      }
    },
  };
}

// member.service.ts
async function create(ctx: TenantAuthContext, input: CreateMemberInput) {
  assertPermission(ctx, "member.manage");
  await memberPolicy.assertCanCreateAtBranch(ctx, input.branchId);
  return db.$transaction(async (tx) => {
    const member = await memberRepository.create(tx, ctx, input);
    await auditService.record(tx, ctx, {
      action: "member.created",
      entityId: member.id,
    });
    return toMemberDto(member);
  });
}

// member.repository.ts (scope comes from authenticated context)
async function findById(db: DbClient, ctx: TenantAuthContext, id: string) {
  return db.gymMember.findFirst({
    where: {
      tenantId: ctx.tenantId,
      id,
      ...memberBranchScope(ctx),
    },
    select: memberSafeSelect,
  });
}

// error.middleware.ts
export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const mapped = mapToAppError(error);
  logSanitizedError(error, req.requestId);
  res.status(mapped.status).json({
    error: {
      code: mapped.code,
      message: mapped.publicMessage,
      requestId: req.requestId,
      ...(mapped.safeDetails ? { details: mapped.safeDetails } : {}),
    },
  });
};
```

No repository accepts a free-form client `where` object. Scope builders must not allow spread order to override tenant/branch constraints; combine authorized scope and validated filters via `AND`. Use parameterized SQL for necessary raw queries. Trainer/member list scopes require assignment/ownership predicate in DB query, not post-filter. Finance and coaching DTOs must be distinct. Cross-tenant FK errors should not disclose foreign object existence.

## 12.5 Middleware and configuration

Ordering: request ID → structured access logger (redacted) → secure headers/CORS → rate limiting → webhook raw-body route when provider enabled → JSON parser with size limit → routes/auth/context/permission/validation → 404 → central error. Handle proxy trust only for known deployment topology. CORS explicit configured origins, credentials only for appropriate origins, no wildcard with credentials. CSRF controls for cookie-authenticated mutations; webhook signature check independent of session auth. Validate configuration at startup; fail readiness for missing production DB/required secrets. Do not put server secrets in `VITE_*`.

# 13. REST API contract

Base `/api/v1`. All tenant endpoints below live under `/gyms/:gymId` unless noted. Platform endpoints use separate `/platform`. Use role-appropriate projections: admin directory endpoints are not available to trainers/members just because they use the same service. IDs UUID, dates ISO, money decimal minor-unit string with currency. Cursor pagination recommended for high-volume lists; bounded `limit` default 25 max 100. Use validated sorting/filters with stable tie-breaker. Return explicit DTOs.

```json
{
  "data": [{ "id": "uuid", "status": "ACTIVE" }],
  "meta": { "nextCursor": null, "hasMore": false }
}
```

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Check the highlighted fields.",
    "details": [{ "field": "email", "message": "Enter a valid email." }],
    "requestId": "req-uuid"
  }
}
```

Use 200 read/update, 201 create, 204 where no response body, 400 malformed input, 401 unauthenticated, 403 action denied, 404 inaccessible resource, 409 conflict/invalid transition, 422 field errors, 429 throttling, 503 dependency unavailable. Never return 200 with hidden error. Every command that may duplicate financial or capacity effects accepts `Idempotency-Key`. For stale records use version/precondition. Document OpenAPI paths, schemas, role requirements, example errors and idempotency behavior.

## 13.1 Endpoint inventory (proposed)

Notation `GET|POST` means distinct operations on path. Commands are intentionally explicit instead of arbitrary status PATCH. All listed writes audit where material. Implement only phase-enabled endpoints.

| Module                      | Method and path                                                                                                                                                                         | Access / intent                                           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Health                      | GET `/health`, `/health/live`, `/health/ready`                                                                                                                                          | Public minimal; readiness checks DB, liveness no DB       |
| Auth                        | POST `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/logout-all`                                                                                                                 | Login public; session-specific; rate-limit                |
| Auth                        | GET `/auth/me`; POST `/auth/context`                                                                                                                                                    | Authenticated identity, switch permitted context          |
| Auth                        | POST `/auth/forgot-password`, `/auth/reset-password`, `/auth/accept-invite`, `/auth/verify-email`                                                                                       | One-time token and rate-limit                             |
| Auth                        | POST `/auth/mfa/enroll`, `/auth/mfa/verify`, `/auth/change-password`                                                                                                                    | Protected, step-up as applicable                          |
| Platform                    | GET `/platform/dashboard`; GET/POST `/platform/gyms`                                                                                                                                    | Platform permission                                       |
| Platform                    | GET/PATCH `/platform/gyms/:id`; POST `.../suspend`, `.../reactivate`, `.../resend-invite`                                                                                               | Platform tenant operations                                |
| Platform billing            | GET/POST `/platform/plans`; POST `/platform/plans/:id/versions`; GET `/platform/gyms/:id/subscription`; POST `.../change-plan`                                                          | Platform billing                                          |
| Platform billing            | GET `/platform/invoices`; POST `/platform/invoices/:id/payments`                                                                                                                        | Platform ledger                                           |
| Platform audit              | GET `/platform/audit`; GET `/platform/gyms/:id/audit`                                                                                                                                   | Platform only                                             |
| Tenant                      | GET/PATCH `/profile`; GET `/onboarding`; GET `/saas-subscription`                                                                                                                       | Gym admin; safe profile for own portals separately        |
| Branches                    | GET/POST `/branches`; GET/PATCH `/branches/:id`; POST `.../deactivate`                                                                                                                  | Gym admin branch scope                                    |
| Staff                       | GET `/staff`; POST `/staff/invitations`; POST `/staff/:id/revoke`; PATCH `/staff/:id/branch-grants`                                                                                     | Authorized gym admin                                      |
| Leads                       | GET/POST `/leads`; GET/PATCH `/leads/:id`; POST `.../transition`, `.../convert`                                                                                                         | Gym admin                                                 |
| Leads                       | GET/POST `/leads/:id/follow-ups`; POST `/follow-ups/:id/complete`, `.../reschedule`                                                                                                     | Gym admin                                                 |
| Members                     | GET/POST `/members`; GET/PATCH `/members/:id`; POST `.../invite`, `.../deactivate`, `.../reactivate`                                                                                    | Gym admin                                                 |
| Members                     | POST `/members/enroll`                                                                                                                                                                  | Transactional gym admin enrollment                        |
| Plans                       | GET/POST `/plans`; GET `/plans/:id`; POST `.../versions`, `.../archive`                                                                                                                 | Gym admin                                                 |
| Subscriptions               | GET `/subscriptions`; POST `/members/:id/subscriptions`; GET `/subscriptions/:id`; POST `.../renew`, `.../freeze`, `.../unfreeze`, `.../cancel`                                         | Gym admin                                                 |
| Requests                    | GET `/member-requests`; POST `/member-requests/:id/approve`, `.../reject`                                                                                                               | Gym admin; approval triggers domain service               |
| Invoices                    | GET/POST `/invoices`; GET `/invoices/:id`; POST `.../issue`, `.../void`; GET `.../document`                                                                                             | Finance permission                                        |
| Payments                    | GET/POST `/payments`; GET `/payments/:id`; POST `.../refunds`; GET `.../receipt`                                                                                                        | Finance permission                                        |
| Attendance                  | GET `/attendance`; POST `/attendance/check-in`; POST `/attendance/:id/check-out`, `.../correct`                                                                                         | Gym admin                                                 |
| Trainers                    | GET/POST `/trainers`; GET/PATCH `/trainers/:id`; POST `.../deactivate`                                                                                                                  | Gym admin                                                 |
| Assignments                 | GET/POST `/assignments`; POST `/assignments/:id/end`, `.../reassign`                                                                                                                    | Gym admin                                                 |
| Scheduling                  | GET/POST `/slots`; GET/PATCH `/slots/:id`; POST `.../cancel`, `.../reschedule`                                                                                                          | Gym admin                                                 |
| Bookings                    | GET/POST `/bookings`; POST `/bookings/:id/cancel`, `.../reschedule`, `.../override`                                                                                                     | Gym admin                                                 |
| Trainer self                | GET `/trainer/me`, `/trainer/dashboard`, `/trainer/members`, `/trainer/members/:id`                                                                                                     | Own trainer + assignment scope                            |
| Trainer self                | GET/PUT `/trainer/availability`; GET `/trainer/sessions`; GET `/trainer/sessions/:id`; POST `.../start`, `.../complete`, `.../no-show`                                                  | Own sessions/availability                                 |
| Trainer workouts            | GET/POST `/trainer/workouts`; GET/PATCH `/trainer/workouts/:id`; POST `.../publish`, `.../retire`                                                                                       | Own programs, current assignment                          |
| Trainer progress            | GET/POST `/trainer/members/:id/progress`; POST `.../notes`                                                                                                                              | Assigned and consent-scoped                               |
| Exercise catalog            | GET `/exercises`; POST `/exercises`                                                                                                                                                     | Read relevant catalog; curate authorized custom exercises |
| Member self                 | GET/PATCH `/member/me`; GET `/member/home`, `/member/memberships`, `/member/plans`, `/member/attendance`, `/member/trainer`                                                             | Own derived member context                                |
| Member requests             | GET/POST `/member/requests`; POST `/member/requests/:id/cancel`                                                                                                                         | Self                                                      |
| Member bookings             | GET `/member/available-slots`; GET/POST `/member/bookings`; GET `/member/bookings/:id`; POST `.../cancel`, `.../reschedule`                                                             | Self eligibility                                          |
| Member workouts             | GET `/member/workouts`; GET `/member/workouts/:id`; POST `/member/workout-logs`; PUT `/member/workout-logs/:id/sets/:setId`; POST `.../complete`                                        | Own assigned published plan and log                       |
| Member progress             | GET/POST `/member/progress`; POST `/member/progress/:id/correction-request`                                                                                                             | Self                                                      |
| Member billing              | GET `/member/invoices`, `/member/invoices/:id`, `.../document`; GET `/member/payments/:id/receipt`                                                                                      | Own only                                                  |
| Notifications               | GET `/notifications`; POST `/notifications/:id/read`, `/notifications/read-all`                                                                                                         | Own context                                               |
| Announcements               | GET/POST `/announcements`; POST `/announcements/:id/publish`                                                                                                                            | Scoped read, gym admin write                              |
| Reporting                   | GET `/dashboard`; GET `/reports/memberships`, `/reports/attendance`, `/reports/collections`, `/reports/leads`, `/reports/trainers`; POST `/reports/exports`; GET `/reports/exports/:id` | Gym admin, finance/export permission as needed            |
| Audit                       | GET `/audit`                                                                                                                                                                            | Gym authorized admin only                                 |
| Support                     | GET/POST `/support/tickets`; POST `/support/tickets/:id/messages`                                                                                                                       | Own/tenant-scoped                                         |
| Platform support            | GET `/platform/support/tickets`; POST `/platform/support/tickets/:id/assign`, `.../resolve`                                                                                             | Authorized platform staff                                 |
| Payment integration (later) | POST `/member/checkout`; POST `/webhooks/payments/:provider`                                                                                                                            | Self; signed webhook public endpoint                      |

Use consistent resource naming. `PATCH` updates editable fields only, never roles, tenant IDs, money totals, or lifecycle status implicitly. For slot changes that affect bookings, require explicit reschedule command. Avoid mass assignment. `PUT` workout set uses a stable client/server set identifier scoped to workout log. OpenAPI should resolve abbreviated `...` paths into actual routes.

# 14. Frontend architecture

```text
client/src/
├── main.tsx
├── app/
│   ├── App.tsx
│   ├── router.tsx
│   ├── providers.tsx
│   ├── guards/
│   │   ├── RequireAuth.tsx
│   │   ├── RequirePortal.tsx
│   │   └── RequirePermission.tsx
│   └── config/
│       ├── navigation.ts
│       └── query-client.ts
├── portals/
│   ├── platform/
│   │   ├── PlatformLayout.tsx
│   │   ├── platform.routes.tsx
│   │   └── pages/
│   ├── gym-admin/
│   │   ├── GymAdminLayout.tsx
│   │   ├── gym-admin.routes.tsx
│   │   └── pages/
│   ├── trainer/
│   │   ├── TrainerLayout.tsx
│   │   ├── trainer.routes.tsx
│   │   └── pages/
│   └── member/
│       ├── MemberLayout.tsx
│       ├── member.routes.tsx
│       └── pages/
├── features/
│   ├── auth/
│   ├── tenants/
│   ├── branches/
│   ├── staff/
│   ├── leads/
│   ├── members/
│   ├── plans/
│   ├── subscriptions/
│   ├── billing/
│   ├── attendance/
│   ├── trainers/
│   ├── schedule/
│   ├── bookings/
│   ├── workouts/
│   ├── progress/
│   ├── reports/
│   ├── platform-billing/
│   ├── notifications/
│   ├── support/
│   └── audit/
├── components/
│   ├── ui/                      # Button, Input, Dialog, Table, Badge, Skeleton
│   ├── layout/                  # Sidebar, Topbar, Breadcrumbs, MobileNav
│   └── feedback/                # EmptyState, ErrorState, ConfirmDialog
├── lib/
│   ├── api-client.ts
│   ├── auth-session.ts
│   ├── query-keys.ts
│   ├── permissions.ts
│   └── formatters.ts
├── hooks/
├── styles/
│   ├── tokens.css
│   ├── base.css
│   └── utilities.css
└── tests/
```

Feature folder example:

```text
features/members/
├── api/member.api.ts
├── hooks/useMembers.ts
├── hooks/useMemberMutations.ts
├── components/MemberTable.tsx
├── components/MemberForm.tsx
├── components/MemberStatus.tsx
├── schemas/member.schema.ts
├── types/member.types.ts
└── index.ts
```

**Proposed dependencies:** React Router for nested layouts/deep links; TanStack Query for server state; React Hook Form + Zod for forms/validation (share schemas only where contract actually matches). Keep existing CSS with tokens or adopt a chosen component library after explicit decision; do not introduce multiple styling systems. Use Context for session metadata/theme and local state for UI; Redux is not necessary for MVP unless a real cross-feature client-state need appears. Choose package versions compatible with current React/TypeScript and lockfile, verify build. No frontend Prisma imports.

## 14.1 Data access and caching

API client attaches access token held in memory if using bearer model, sends appropriate credentials for refresh cookie, maps errors to typed `ApiError`, supports abort signal. Single-flight refresh on 401 with one retry, no retry loop; logout on failure. Query keys include portal/context/tenant/branch and parameters, e.g. `["gym", gymId, branchId, "members", filters]`. Keep caches separated even for same user multi-role. On tenant switch/logout cancel requests and clear prior sensitive data. Invalidate precise keys after successful mutations; finance/dashboard counts refreshed. Never persist private query cache by default. UI access checks are UX convenience only; backend authoritative.

## 14.2 Component conventions

Portal page orchestrates route parameters, queries and composition. Feature components handle domain presentation; primitives have no business logic. Avoid giant `App.tsx`, monolithic global store and repeated portal layouts. Keep hooks small, typed props, error boundaries and lazy-loaded routes. Server validation messages map to field errors. Use accessible dialog focus behavior and explicit button type. Add Playwright or equivalent for role flows and browser navigation; test responsive views and accessibility.

# 15. Security, privacy and financial integrity

- Passwords: use established Argon2id or appropriately configured bcrypt implementation, normalized email, rate-limit credentials/reset, generic errors, avoid plaintext storage. Require MFA for platform accounts in production; step-up for sensitive grants/refunds where configured.
- Proposed session strategy: short-lived signed access token (~10–15 minutes) in frontend memory, rotating opaque refresh token in `HttpOnly`, `Secure` production cookie, appropriate SameSite/path/domain. Store hashed refresh token and family; detect reuse, revoke family. Verify token issuer/audience/algorithm/expiry and current auth version; revocation must actually take effect. Protect cookie-authenticated endpoints with origin/CSRF checks. Same-origin frontend/API proxy preferred; explicitly design cross-origin dev/prod if needed.
- Tenant isolation: mandatory repository scope, composite foreign keys, policy tests, tenant-scoped indexes; optional PostgreSQL row-level security as defense-in-depth only after testing connection-pool and transaction context. Never assume RLS is active without evidence. Separate DB app/migration roles with least privilege.
- Sensitive data: minimize DOB, emergency contacts and health/progress details. Explicit purpose-based consent and withdrawal workflows. No unnecessary health information in admin dashboards, analytics, logs, exports or notifications. Encrypt transport, backups and storage; evaluate field-level encryption for restricted notes. Define access/correction/deletion/retention policy with legal review before launch.
- Validation and injection: strict schemas for body, params and query; reject unexpected fields; parameterized SQL; escape user content; safe URL/redirect handling; limit JSON and future uploads, scan files and use scoped signed downloads if implemented. Never allow arbitrary HTML or file paths.
- Audit: append-only material actions with actor, context, entity, timestamp, request ID, sanitized before/after, reason. Protect audit records from normal update/delete. Redact credentials, token hashes, notes and sensitive values; don't log full request bodies. Security events separate if useful.
- Payments: manual MVP is a record of externally received funds, not a processor. Later integrate hosted checkout provider (selection TBD; INR-friendly option if India launch). Backend controls amount and reference. Verify raw-body signature, timestamp/replay and event id; reconcile amount/currency/order, persist dedupe. Do not store PAN/CVV or trust browser success. Refund and receipt/tax rules require jurisdiction/business approval. Platform SaaS billing remains separate.
- Support and privacy: no member impersonation in MVP. Restrict support payloads and exports; monitor privileged access. Define breach response, secure key rotation and incident ownership. No claim of legal compliance absent a formal assessment.
- Account lifecycle: deactivation and role revocation invalidate active contexts; last gym admin and last platform admin protections; invite/reset token expiry and one-time use. Retention/deletion workflows distinguish legal financial retention from profile deletion.

# 16. Performance, deployment and observability

Proposed engineering targets (not measured): p95 read ≤ 500 ms for typical indexed lists, p95 check-in/booking ≤ 1 s excluding external calls, initial pilot workload 100 tenants / up to 2,000 members per tenant and 100 concurrent requests across system. Benchmark with representative seed and adjust to deployment budget; no claim of current capacity. Availability objective 99.9% after production operational readiness; pilot can have lower documented target. Aim RPO ≤ 24h and RTO ≤ 4h with tested backups; choose stricter goals if business requires.

- Pagination, DB indexes matching tenant/status/date filters, select only needed columns, avoid N+1, use EXPLAIN on slow queries. Tenant-aware aggregation. No per-tenant database by default. Add read replica/cache only with measured need.
- Dev: preserve current Docker compose DB/API/client, host port 55432, hot reload and documented setup. Use `.dockerignore` to exclude node_modules, generated caches and secrets. Avoid bundling dependency trees in future zip uploads.
- Production: static client/nginx (or chosen static host) with SPA fallback and same-origin `/api` reverse proxy where possible; API and worker separate processes, managed PostgreSQL with TLS and backups. Production migration job runs once using migration credential before compatible deployment; never run destructive reset. Ensure production image has needed artifacts/Prisma runtime; do not assume migration CLI exists after `npm ci --omit=dev`. Run non-root, health checks, bounded shutdown, secrets through host.
- Environment: NODE_ENV, PORT, DATABASE_URL, DIRECT_DATABASE_URL, CLIENT_ORIGIN, PUBLIC_APP_URL, auth signing keys/issuer/audience, refresh cookie settings, email provider config, worker intervals, storage settings if enabled, payment provider secrets if enabled. Provide `.env.example` placeholders, not real secrets. Test DB separate URL.
- Health: keep current `/api/v1/health` compatibility until clients migrate; add `/health/live` and `/health/ready`; production readiness requires configured reachable DB and required config. Unconfigured DB currently returns 200; revise deliberately, not accidentally. Do not leak infrastructure details.
- Observability: structured logs with requestId, route template, tenant ID (non-sensitive), status, duration; metrics for API latency/error rate, pool usage, job lag, failed notifications, authorization denials, payment reconciliation and booking conflicts. Alert on repeated failures. Correlate API → outbox → worker. Avoid logging identifiers unnecessarily.
- Jobs: claim due rows atomically (`FOR UPDATE SKIP LOCKED` or equivalent), lease, bounded retries, dead-letter/admin operational view. Reminder dedupe by subscription + event/date + channel; schedule in tenant timezone; job retries must not reissue invoice or double notify. No external side effect from GET.
- CI: install from lockfile; generate Prisma, build shared, format check, lint, typecheck, unit/integration tests with seeded isolated DB, build, e2e smoke; enforce PR checks. Dependency scanning and secret scanning. Verify container builds and migrations in staging. Backups and restore drill, runbook for DB outage, provider outage and compromised account.

# 17. Dashboard definitions and reports

Every metric has source, scope, period and drilldown. Never hardcode trend percentages.

| KPI                  | Definition                                                                                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Active members       | Distinct members with at least one effective active access subscription at as-of time, tenant/branch scope                             |
| Expiring soon        | Effective subscriptions with end-exclusive date in configured local next N-day range; count and label subscriptions vs members clearly |
| Today check-ins      | Count accepted attendance session starts in branch-local day; separate unique visitors metric                                          |
| Current occupancy    | Open attendance sessions, label as recorded occupancy; not guaranteed physical occupancy                                               |
| Collections          | Settled payments received in date interval minus settled refunds; currency-specific; branch attribution defined by invoice/transaction |
| Outstanding          | Sum positive invoice balance for issued nonvoid invoices as of timestamp; separate overdue subset                                      |
| Lead conversion      | Converted leads among explicitly defined cohort / cohort size; show date basis; avoid division by zero                                 |
| Trainer utilization  | Booked or completed session minutes / available minutes for period; distinguish booking vs completion                                  |
| Platform active gyms | Tenants in ACTIVE state; not gym member count                                                                                          |
| SaaS revenue         | Platform ledger only, separate from tenant collections                                                                                 |

Dashboard filters must match drill-down lists. For multi-currency platform metrics group by currency; no fabricated conversion rate. Exports enforce same policy and filters. CSV injection protection for user-controlled cells. Provide metadata for time zone/period and generated timestamp.

# 18. Test strategy and release acceptance

## 18.1 Test pyramid

Unit: date boundaries, money, lifecycle transitions, permission mapping, policy predicates, idempotency hash, plan entitlement, attendance validation, credit calculations. Mock repositories/adapters, not core business rules.

Integration: migrated PostgreSQL with two tenants, distinct branches and identities. Real composite FK rejection, scoped queries, transactions, race conditions, rollback, seed isolation, auth refresh reuse. Use Supertest against `createApp` with injectable dependencies. Tests must not run against production or shared development DB.

E2E: separate users for each portal, login/context switch, invite, enroll, renew, check-in, assign, book, complete, member log, restricted route, responsive navigation and deep links. Test keyboard-only and screen-reader-relevant names. Mock external providers in tests, not production paths.

## 18.2 Critical acceptance scenarios

| ID      | Scenario                                                  | Pass condition                                                    |
| ------- | --------------------------------------------------------- | ----------------------------------------------------------------- |
| SEC-01  | Gym A admin guesses Gym B member ID                       | 404 and no leakage, even if permission name is valid              |
| SEC-02  | Trainer requests unassigned member or finance API         | Denied; list/count/export also scoped                             |
| SEC-03  | Member tampers with another member ID                     | Cannot view or modify record                                      |
| SEC-04  | Platform admin calls tenant health/progress data endpoint | Denied absent approved explicit scope (not MVP)                   |
| SEC-05  | Revoked staff uses still-unexpired access token           | Context invalidated, request denied                               |
| SEC-06  | User switches from gym A to B                             | Old queries aborted/cache removed; no flash of A data             |
| SEC-07  | Forged tenant header/role and mass-assigned payload       | No privilege escalation; validation rejects                       |
| SEC-08  | Invite/reset token reused/expired                         | Denied without duplicate grants                                   |
| SEC-09  | Refresh token replay                                      | Session family revoked according to policy                        |
| SEC-10  | Disabled tenant                                           | Operational actions blocked; only explicit billing/support remain |
| FIN-01  | Two simultaneous payments exceed invoice                  | At most valid allocation committed; no negative balance           |
| FIN-02  | Retry same payment/enrollment request                     | One transaction/receipt; stable result                            |
| FIN-03  | Partial refund                                            | Ledger and derived balance reconcile; original payment retained   |
| FIN-04  | Provider callback spoof (later)                           | No settlement without verified event                              |
| SUB-01  | Plan price edited after purchase                          | Historical subscription/invoice unchanged                         |
| SUB-02  | Month-end/expiry/freeze/time zone boundary                | Deterministic coverage and rejection at exact expiry              |
| ATT-01  | Concurrent check-in same member                           | One open session only                                             |
| ATT-02  | Expired/frozen/wrong branch membership                    | Reject; actionable reason; no attendance row                      |
| ATT-03  | Correction                                                | Actor/reason/before-after retained                                |
| BOOK-01 | Two users compete for final slot                          | Capacity never exceeded; loser gets conflict                      |
| BOOK-02 | Same trainer overlaps schedule                            | Reject at concurrency-safe layer                                  |
| BOOK-03 | Reschedule fails to reserve new slot                      | Original booking/credits remain intact                            |
| BOOK-04 | Complete session twice                                    | One credit consumption                                            |
| TR-01   | Trainer reassigned away                                   | No further private member access                                  |
| TR-02   | Published workout edited                                  | New version; prior logs unchanged                                 |
| ME-01   | Member pending renewal                                    | No automatic active entitlement until approved/payment condition  |
| UX-01   | Refresh on nested page                                    | Page loads correctly in dev and production SPA                    |
| UX-02   | Keyboard navigation and dialog                            | Visible focus, correct escape/restore, accessible labels          |
| UX-03   | Slow network/error/empty                                  | Explicit state and no duplicate submit                            |
| OPS-01  | Outbox retries                                            | No duplicate material effects; failures visible                   |
| OPS-02  | Database unavailable                                      | Readiness unhealthy, safe error, recovery verified                |
| MIG-01  | Migrate prior schema with sample records                  | No unintended record loss, mapped or quarantined with report      |

# 19. Implementation roadmap (phased, not time estimates)

## Phase 0 — Audit and baseline

Document real tree and package versions; remove dependencies/build outputs from distribution (not source); verify `npm ci`, generation, lint, format, typecheck, tests and build in clean environment. Check `.gitignore`, `.dockerignore`, migration/seed and CI. Commit baseline and ADRs for tenant model, auth, API architecture and finance. Inventory existing DB data and decide migration path. Exit: reproducible baseline or documented blockers, no business feature work until baseline understood.

## Phase 1 — Architecture, identity and tenant foundation

Refactor app composition, middleware/errors/env/logging; introduce health/readiness and module pattern. Add validated auth, session rotation/reset/invitation, platform grants and tenant memberships/branches; MFA before production platform login. Add router/layouts, login/context selector and four protected portal shells (functional empty states). Add two-tenant fixture, isolation tests. Exit: verified login/refresh/logout, context switching, negative cross-tenant tests and real routes.

## Phase 2 — Master Admin and gym onboarding

Platform gym create wizard, tenant lifecycle, initial gym admin invite, branch setup, onboarding checklist, staff invite/revoke, SaaS plan metadata if enabled. Platform audit and basic support. Exit: create gym → invite → accept → configure, suspension and reactivation correctly scoped.

## Phase 3 — Core gym CRM and subscriptions

Lead pipeline/follow-ups/conversion, member list/detail/enrollment, plan versioning, member subscription lifecycle and request flows. Add member portal own profile and membership screens. Integrate manual invoice/payment in a working vertical slice for activation (not fake paid flags). Exit: enrollment, paid/pending activation, renewal/freeze/cancel invariants tested.

## Phase 4 — Gym finance and attendance

Complete invoice/receipt/refund flows, reconciliation, scoped financial reports, check-in/out and corrections. Add member billing and attendance. Expiry jobs/reminders and audit. Exit: finance concurrency/idempotency and expiry boundary tests pass; no duplicate open sessions.

## Phase 5 — Trainer and scheduling

Trainer profiles/assignments, portal dashboard/member access, availability and slots, bookings, session lifecycle/credit ledger, member booking experience. Exit: race-safe bookings, no overlapping trainer slots, reassignment revokes access and credits reconcile.

## Phase 6 — Coaching and progress

Exercise catalog, templates, workout builder/versioning, member logs, progress/consent, notifications. Exit: trainer cannot access unrelated data; published plans immutable; member self-service and accessible mobile workflows verified.

## Phase 7 — Reports, hardening, launch readiness

Real KPIs, exports, audit review, security testing, MFA/step-up, accessibility, performance tests, production Docker/CI, backup/restore and operational docs. No public launch until privacy/legal and billing policy review, production config/monitoring and support process. Exit: acceptance suite and actual staging smoke results recorded.

## Phase 8 — Optional enhancements

Online provider integration, self-serve SaaS billing, QR access, classes/waitlists if not already scoped, messaging, nutrition, equipment, marketing, PWA/native app, advanced analytics. Require separate PRD/ADR for each. Do not block MVP on AI features or microservices.

# 20. Migration from current generic CRM

## 20.0 Project rebranding — PULSE

- Product display name: **PULSE**. Descriptor: Gym Management CRM & SaaS. Project/repository slug: `pulse`. Suggested npm workspace scope: `@pulse` with `@pulse/client`, `@pulse/server` and `@pulse/shared` (private workspace packages, not a claim of public registry availability). Use Pulse Control, Pulse Business, Pulse Coach and Pulse Active for the four portal display names.
- During Phase 0, inventory all legacy branding references and identify infrastructure identifiers that must remain compatible. During Phase 1, update the application title, shared app-name constant, portal branding, package names and internal imports, lockfile, README, documentation, tests, and deployment metadata where appropriate.
- Coordinate repository/folder and deployment name changes with the owner; do not automatically rename production databases, Docker volumes, live services, DNS, existing migration history, secrets or persisted IDs. Maintain existing data and compatibility; explicitly plan any required infrastructure rename.
- Regenerate the lockfile with npm, not manual bulk replacement. Verify workspace builds, imports, tests, Docker configuration and all four portal layouts. Keep historical audit references to the original archive accurate.
- Logo assets, domain availability and trademark clearance remain separate product-owner decisions; do not represent the working name as legally cleared.

1. Preserve initial committed migration and generated-client configuration. Determine whether current DB is development-only. If only demo seed, a new clean gym schema may be acceptable after owner approval; still prefer forward migrations for established deployments. Never reset a database because archive appears early-stage.
2. Retain `Organization` as physical tenant model initially; present Gym in UI. Introduce branch and status/timezone/currency fields. Backfill defaults only after reviewing records; mark unconfigured gyms as onboarding required rather than inventing data.
3. Create `TenantMembership` with new role semantics and separate `PlatformRoleGrant`; migrate legacy `Membership` associations after review. Do NOT map old OWNER to platform admin. A legacy OWNER may map to gym admin only when confirmed tenant ownership; legacy MEMBER is ambiguous (employee vs trainer vs client), so quarantine/require explicit role selection. Drop global unique on user only after new association constraints and references are ready.
4. Keep `User`, refresh session and invitation concepts but enhance with token family, verification, status and secure generation. Do not reuse unverified legacy invitation/session tokens blindly; invalidate if incompatible.
5. Generic `Client` can map to `GymMember` only with explicit business mapping and data review. `Lead` can retain useful contact, status and follow-up fields, replacing company/project assumptions. Generic `Project`/`Task` are not workout/session equivalents; archive or retain legacy tables until data migration approved. `Activity` can seed non-authoritative history; new audit events have explicit fields. Do not fabricate memberships, payment records or progress.
6. Add new tables in dependency order: identity/tenant/branch → profiles/lead → plans/subscriptions → billing → attendance → trainer/scheduling → coaching → notification/report jobs. Backfill, verify counts and orphan checks, apply stricter constraints, switch application reads/writes, only later remove deprecated fields with approval. If old and new coexist, document compatibility.
7. Prisma generation after migration, update TypeScript references, rerun test fixtures. Generated files never hand edited. Review SQL for partial/exclusion indexes and use explicit migration names.
8. Seed deterministic two gyms, two branches each, platform admin, gym admin, trainer and member roles, one multi-gym user, paid/expired/frozen/pending subscriptions, invoices, assignments and bookings. Use local-only credentials supplied via safe dev setup; seed refuses production unless separately authorized.
9. Rollback: prefer backward-compatible app rollback and forward corrective migration; backup and verify restore before non-backward-compatible change. Record migration report and data assumptions.

# 21. Decisions requiring product-owner confirmation

| Decision                     | Proposed initial baseline                                                         |
| ---------------------------- | --------------------------------------------------------------------------------- |
| Product branding             | PULSE (new working brand; commercial name clearance not verified)                 |
| Multiple branches            | Supported, gym tenant isolation                                                   |
| Member self-registration     | Invite-only MVP                                                                   |
| Staff access tiers           | Gym admin with scoped permissions; trainer separate; receptionist later           |
| Plan overlap/add-ons         | No overlapping same entitlement; PT credit support, add-ons later                 |
| Partial payment access       | Default no activation until configured payment requirement met                    |
| Freeze calculation           | Policy snapshot; exact extension calendar-day rule approved before implementation |
| Refund/tax policy            | Manual records, explicit rules/legal review; no invented tax rates                |
| Online payment provider      | Deferred, adapter only                                                            |
| Platform SaaS pricing/trials | Metadata/manual plan until commercial model agreed                                |
| Member minor onboarding      | Adult MVP; guardian workflows require separate policy                             |
| Health records               | Minimal optional consent-scoped coaching data; no clinical features               |
| Notifications                | In-app plus transactional email; SMS/WhatsApp later with provider and consent     |
| Production hosting           | Unselected; standard container/static architecture                                |
| Existing data                | Unknown; inspect and obtain approval before destructive schema changes            |
| UI kit                       | Existing CSS tokens and accessible components initially; choose library if useful |

# 22. Definition of done

A module is complete only when migration (if any), scoped backend routes, controller/service/repository/policy/validation, explicit DTOs, OpenAPI contract, real frontend screens with all states, audit/idempotency where required, role/tenant negative tests, responsive/accessibility checks and actual lint/typecheck/test/build results exist. No placeholder or fake production metrics. Update docs and implementation-status table. Release readiness is not just UI completion.

## Suggested first instruction to the AI coding agent

Read this entire PRD and inspect the current legacy Workspira repository and plan its migration to PULSE. Implement **Phase 0 only** first. Return a factual audit, baseline verification results, migration/data risk assessment, target tree and small commits/plan for Phase 1. Do not delete or rewrite the existing schema blindly. After Phase 0 is accepted, implement Phase 1 as a complete working vertical slice using Express route/controller/service/repository modules with explicit controller try/catch and centralized error middleware, tenant isolation and four role-based portal layouts. Every subsequent phase must satisfy its exit criteria and update documentation. Never claim unimplemented functionality is complete.
