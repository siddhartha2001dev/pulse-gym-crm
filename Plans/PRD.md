# PULSE — Product Requirements Reference

The authoritative product requirements and system design specifications live in:

- [`../../Plans/PULSE_GYM_CRM_PRD.md`](../../Plans/PULSE_GYM_CRM_PRD.md)
- [`../../Plans/design.md`](../../Plans/design.md)
- [`../../Plans/readme.md`](../../Plans/readme.md)

## Product Identity & Portals

PULSE is a multi-tenant Gym Management CRM & SaaS organized as a single React + Express + PostgreSQL/Prisma modular monolith with four role-based portal experiences:

| Portal Name        | Role Identity        | Route Namespace     | Scope                                                          |
| ------------------ | -------------------- | ------------------- | -------------------------------------------------------------- |
| **Pulse Control**  | `PLATFORM_ADMIN`     | `/platform/*`       | Platform provisioning, tenant lifecycle, SaaS administration   |
| **Pulse Business** | `OWNER`, `GYM_ADMIN` | `/gym/:gymId/*`     | Gym operations, members, trainers, billing, settings           |
| **Pulse Coach**    | `TRAINER`            | `/trainer/:gymId/*` | Assigned members, schedules, workouts, consented progress      |
| **Pulse Active**   | `MEMBER`             | `/member/:gymId/*`  | Self-service profile, membership, bookings, workouts, progress |

## Core Architectural & Security Commitments

1. **Tenant isolation**: `Organization` is the tenant isolation boundary. Platform roles never implicitly bypass tenant authorization.
2. **Modular monolith**: Every domain lives under `server/src/modules/<Domain>_module/` following `route -> controller -> service -> repository -> Prisma`.
3. **Phase-gated delivery**: Implement only the active phase scope without introducing mock metrics or unverified controls. See [`IMPLEMENTATION_STATUS.md`](./IMPLEMENTATION_STATUS.md) and [`RBAC.md`](./RBAC.md).
