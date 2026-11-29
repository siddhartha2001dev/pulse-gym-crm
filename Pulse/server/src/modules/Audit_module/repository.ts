import { randomUUID } from "node:crypto";
import type {
  AuditOutcome,
  AuditScope,
  AuditSeverity,
  Prisma,
  PrismaClient,
} from "../../generated/prisma/client.js";
import type { AuditLogFilters } from "./types.js";

export type AuditDatabase = PrismaClient | Prisma.TransactionClient;

export type PersistAuditLogData = {
  scope: AuditScope;
  organizationId: string | null;
  actorUserId: string | null;
  actorRole: string | null;
  actorDisplayName: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  resourceLabel: string | null;
  description: string | null;
  previousValue?: Prisma.InputJsonValue;
  newValue?: Prisma.InputJsonValue;
  metadata?: Prisma.InputJsonValue;
  outcome: AuditOutcome;
  severity: AuditSeverity;
  requestId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
};

function buildAuditWhereClause(
  baseScope: { scope: AuditScope; organizationId?: string },
  filters: AuditLogFilters,
): Prisma.AuditLogWhereInput {
  const andConditions: Prisma.AuditLogWhereInput[] = [{ scope: baseScope.scope }];

  if (baseScope.organizationId) {
    andConditions.push({ organizationId: baseScope.organizationId });
  } else if (filters.organizationId) {
    andConditions.push({ organizationId: filters.organizationId });
  }

  if (filters.action) {
    andConditions.push({ action: filters.action });
  }
  if (filters.actorUserId) {
    andConditions.push({ actorUserId: filters.actorUserId });
  }
  if (filters.resourceType) {
    andConditions.push({ resourceType: filters.resourceType });
  }
  if (filters.outcome) {
    andConditions.push({ outcome: filters.outcome });
  }
  if (filters.severity) {
    andConditions.push({ severity: filters.severity });
  }
  if (filters.startDate || filters.endDate) {
    andConditions.push({
      createdAt: {
        ...(filters.startDate ? { gte: filters.startDate } : {}),
        ...(filters.endDate ? { lte: filters.endDate } : {}),
      },
    });
  }
  if (filters.search) {
    andConditions.push({
      OR: [
        { actorDisplayName: { contains: filters.search, mode: "insensitive" } },
        { resourceLabel: { contains: filters.search, mode: "insensitive" } },
        { resourceId: { contains: filters.search, mode: "insensitive" } },
        { description: { contains: filters.search, mode: "insensitive" } },
        { action: { contains: filters.search, mode: "insensitive" } },
      ],
    });
  }

  return { AND: andConditions };
}

const AUDIT_LIST_SELECT = {
  id: true,
  scope: true,
  organizationId: true,
  actorUserId: true,
  actorRole: true,
  actorDisplayName: true,
  action: true,
  resourceType: true,
  resourceId: true,
  resourceLabel: true,
  description: true,
  outcome: true,
  severity: true,
  createdAt: true,
  organization: {
    select: {
      name: true,
    },
  },
} satisfies Prisma.AuditLogSelect;

const AUDIT_DETAIL_SELECT = {
  ...AUDIT_LIST_SELECT,
  previousValue: true,
  newValue: true,
  metadata: true,
  requestId: true,
} satisfies Prisma.AuditLogSelect;

/**
 * Append-only audit log persistence. Never exposes update or delete operations.
 */
export function createAuditLog(database: AuditDatabase, data: PersistAuditLogData) {
  return database.auditLog.create({
    data: {
      id: randomUUID(),
      scope: data.scope,
      organizationId: data.organizationId,
      actorUserId: data.actorUserId,
      actorRole: data.actorRole,
      actorDisplayName: data.actorDisplayName,
      action: data.action,
      resourceType: data.resourceType,
      resourceId: data.resourceId,
      resourceLabel: data.resourceLabel,
      description: data.description,
      ...(data.previousValue !== undefined ? { previousValue: data.previousValue } : {}),
      ...(data.newValue !== undefined ? { newValue: data.newValue } : {}),
      ...(data.metadata !== undefined ? { metadata: data.metadata } : {}),
      outcome: data.outcome,
      severity: data.severity,
      requestId: data.requestId,
      ipAddress: data.ipAddress,
      userAgent: data.userAgent,
    },
  });
}

export function findPlatformAuditLogs(database: AuditDatabase, filters: AuditLogFilters) {
  return database.auditLog.findMany({
    where: buildAuditWhereClause({ scope: "PLATFORM" }, filters),
    orderBy: [{ createdAt: filters.sortOrder }, { id: filters.sortOrder }],
    skip: (filters.page - 1) * filters.limit,
    take: filters.limit,
    select: AUDIT_LIST_SELECT,
  });
}

export function countPlatformAuditLogs(database: AuditDatabase, filters: AuditLogFilters) {
  return database.auditLog.count({
    where: buildAuditWhereClause({ scope: "PLATFORM" }, filters),
  });
}

export function findPlatformAuditLogById(database: AuditDatabase, auditLogId: string) {
  return database.auditLog.findFirst({
    where: { id: auditLogId, scope: "PLATFORM" },
    select: AUDIT_DETAIL_SELECT,
  });
}

export async function findPlatformAuditFilterData(database: AuditDatabase) {
  const [resourceTypes, organizations] = await Promise.all([
    database.auditLog.findMany({
      where: { scope: "PLATFORM" },
      distinct: ["resourceType"],
      select: { resourceType: true },
      orderBy: { resourceType: "asc" },
    }),
    database.organization.findMany({
      select: { id: true, name: true, slug: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return {
    resourceTypes: resourceTypes.map((row) => row.resourceType),
    organizations,
  };
}

export function findTenantAuditLogs(
  database: AuditDatabase,
  organizationId: string,
  filters: AuditLogFilters,
) {
  return database.auditLog.findMany({
    where: buildAuditWhereClause({ scope: "TENANT", organizationId }, filters),
    orderBy: [{ createdAt: filters.sortOrder }, { id: filters.sortOrder }],
    skip: (filters.page - 1) * filters.limit,
    take: filters.limit,
    select: AUDIT_LIST_SELECT,
  });
}

export function countTenantAuditLogs(
  database: AuditDatabase,
  organizationId: string,
  filters: AuditLogFilters,
) {
  return database.auditLog.count({
    where: buildAuditWhereClause({ scope: "TENANT", organizationId }, filters),
  });
}

export function findTenantAuditLogById(
  database: AuditDatabase,
  organizationId: string,
  auditLogId: string,
) {
  return database.auditLog.findFirst({
    where: { id: auditLogId, scope: "TENANT", organizationId },
    select: AUDIT_DETAIL_SELECT,
  });
}
