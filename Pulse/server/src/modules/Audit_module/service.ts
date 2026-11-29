import { AppError } from "../../errors/AppError.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  ALL_AUDIT_ACTIONS,
  AUDIT_ACTION_METADATA,
  AUDIT_RESOURCE_TYPES,
  type AuditAction,
} from "./constants.js";
import * as auditRepository from "./repository.js";
import { sanitizeAuditPayload } from "./sanitize.js";
import type {
  AuditFilterOptions,
  AuditLogDetail,
  AuditLogFilters,
  AuditLogListItem,
  CreateAuditEventInput,
  PaginatedAuditLogs,
} from "./types.js";

const VALID_ACTION_SET = new Set<string>(ALL_AUDIT_ACTIONS);
const SECURITY_FLOOD_WINDOW_MS = 60_000;
const SECURITY_FLOOD_MAX_PER_KEY = 15;
const securityFloodCounters = new Map<string, { count: number; resetAt: number }>();

function actionLabel(action: string): string {
  const known = AUDIT_ACTION_METADATA[action as AuditAction];
  return known ? known.label : action.replaceAll("_", " ").toLowerCase();
}

function defaultSeverity(action: AuditAction) {
  return AUDIT_ACTION_METADATA[action]?.defaultSeverity ?? "INFO";
}

function mapListItem(
  row: Awaited<ReturnType<typeof auditRepository.findPlatformAuditLogs>>[number],
): AuditLogListItem {
  return {
    id: row.id,
    scope: row.scope,
    organizationId: row.organizationId,
    organizationName: row.organization?.name ?? null,
    actorUserId: row.actorUserId,
    actorRole: row.actorRole,
    actorDisplayName: row.actorDisplayName,
    action: row.action,
    actionLabel: actionLabel(row.action),
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    resourceLabel: row.resourceLabel,
    description: row.description,
    outcome: row.outcome,
    severity: row.severity,
    createdAt: row.createdAt,
  };
}

function mapDetail(
  row: NonNullable<Awaited<ReturnType<typeof auditRepository.findPlatformAuditLogById>>>,
): AuditLogDetail {
  return {
    ...mapListItem(row),
    previousValue: row.previousValue,
    newValue: row.newValue,
    metadata: row.metadata,
    requestId: row.requestId,
  };
}

function allowBestEffortWrite(key: string): boolean {
  const now = Date.now();
  if (securityFloodCounters.size > 500) {
    for (const [entryKey, entry] of securityFloodCounters) {
      if (entry.resetAt <= now) {
        securityFloodCounters.delete(entryKey);
      }
    }
  }

  const current = securityFloodCounters.get(key);
  const bucket =
    !current || current.resetAt <= now
      ? { count: 0, resetAt: now + SECURITY_FLOOD_WINDOW_MS }
      : current;
  bucket.count += 1;
  securityFloodCounters.set(key, bucket);
  return bucket.count <= SECURITY_FLOOD_MAX_PER_KEY;
}

/**
 * Validates, sanitizes, and persists an audit event using either a root PrismaClient
 * or an active transaction client. Throws AppError on invalid scope/action so mandatory
 * transactional audits roll back cleanly.
 */
export async function recordAuditEvent(
  database: auditRepository.AuditDatabase,
  input: CreateAuditEventInput,
) {
  const normalizedAction = input.action.trim().toUpperCase();
  if (!VALID_ACTION_SET.has(normalizedAction)) {
    throw new AppError("Unsupported audit action.", 400, "INVALID_AUDIT_EVENT");
  }

  const normalizedResourceType = input.resourceType.trim().toUpperCase();
  if (!normalizedResourceType) {
    throw new AppError("Audit resourceType is required.", 400, "INVALID_AUDIT_EVENT");
  }

  if (input.scope === "TENANT" && !input.organizationId) {
    throw new AppError(
      "Tenant-scoped audit events require an organizationId.",
      400,
      "INVALID_AUDIT_EVENT",
    );
  }

  const typedAction = normalizedAction as AuditAction;

  return auditRepository.createAuditLog(database, {
    scope: input.scope,
    organizationId: input.organizationId ?? null,
    actorUserId: input.actorUserId ?? null,
    actorRole: input.actorRole ? input.actorRole.slice(0, 40) : null,
    actorDisplayName: input.actorDisplayName ? input.actorDisplayName.trim().slice(0, 160) : null,
    action: typedAction,
    resourceType: normalizedResourceType.slice(0, 80),
    resourceId: input.resourceId ? input.resourceId.slice(0, 120) : null,
    resourceLabel: input.resourceLabel ? input.resourceLabel.trim().slice(0, 200) : null,
    description: input.description ? input.description.trim().slice(0, 500) : null,
    previousValue: sanitizeAuditPayload(input.previousValue),
    newValue: sanitizeAuditPayload(input.newValue),
    metadata: sanitizeAuditPayload(input.metadata, 4 * 1024),
    outcome: input.outcome ?? "SUCCESS",
    severity: input.severity ?? defaultSeverity(typedAction),
    requestId: input.requestId ? input.requestId.slice(0, 80) : null,
    ipAddress: input.ipAddress ? input.ipAddress.slice(0, 64) : null,
    userAgent: input.userAgent ? input.userAgent.slice(0, 255) : null,
  });
}

/**
 * Records out-of-transaction security/auth failure events on a best-effort basis,
 * preventing database logging errors or repeated failures from breaking auth responses.
 */
export async function recordBestEffortSecurityAudit(
  database: PrismaClient,
  input: CreateAuditEventInput,
): Promise<void> {
  const floodKey = `${input.action}:${input.ipAddress ?? input.actorUserId ?? "global"}`;
  if (!allowBestEffortWrite(floodKey)) {
    return;
  }

  try {
    await recordAuditEvent(database, input);
  } catch (error) {
    console.error("Best-effort security audit persistence failed", {
      action: input.action,
      error: error instanceof Error ? error.name : "UnknownError",
    });
  }
}

export async function getPlatformAuditLogs(
  database: PrismaClient,
  filters: AuditLogFilters,
): Promise<PaginatedAuditLogs> {
  const [rows, total] = await Promise.all([
    auditRepository.findPlatformAuditLogs(database, filters),
    auditRepository.countPlatformAuditLogs(database, filters),
  ]);

  return {
    data: rows.map(mapListItem),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.limit)),
    },
  };
}

export async function getPlatformAuditLogById(
  database: PrismaClient,
  auditLogId: string,
): Promise<AuditLogDetail> {
  const record = await auditRepository.findPlatformAuditLogById(database, auditLogId);
  if (!record) {
    throw new AppError("The requested audit log was not found.", 404, "AUDIT_LOG_NOT_FOUND");
  }
  return mapDetail(record);
}

export async function getPlatformAuditFilterOptions(
  database: PrismaClient,
): Promise<AuditFilterOptions> {
  const { resourceTypes, organizations } =
    await auditRepository.findPlatformAuditFilterData(database);

  const mergedResourceTypes = Array.from(
    new Set([...Object.values(AUDIT_RESOURCE_TYPES), ...resourceTypes]),
  ).sort();

  return {
    actions: ALL_AUDIT_ACTIONS.map((action) => ({
      value: action,
      label: AUDIT_ACTION_METADATA[action].label,
    })),
    resourceTypes: mergedResourceTypes,
    outcomes: ["SUCCESS", "FAILURE", "DENIED"],
    severities: ["INFO", "WARNING", "CRITICAL"],
    organizations,
  };
}

export async function getTenantAuditLogs(
  database: PrismaClient,
  organizationId: string,
  filters: AuditLogFilters,
): Promise<PaginatedAuditLogs> {
  const [rows, total] = await Promise.all([
    auditRepository.findTenantAuditLogs(database, organizationId, filters),
    auditRepository.countTenantAuditLogs(database, organizationId, filters),
  ]);

  return {
    data: rows.map(mapListItem),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.limit)),
    },
  };
}

export async function getTenantAuditLogById(
  database: PrismaClient,
  organizationId: string,
  auditLogId: string,
): Promise<AuditLogDetail> {
  const record = await auditRepository.findTenantAuditLogById(database, organizationId, auditLogId);
  if (!record) {
    throw new AppError("The requested audit log was not found.", 404, "AUDIT_LOG_NOT_FOUND");
  }
  return mapDetail(record);
}
