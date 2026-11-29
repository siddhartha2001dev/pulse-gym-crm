import { AppError } from "../../errors/AppError.js";
import type { AuditOutcome, AuditSeverity } from "../../generated/prisma/client.js";
import type { RequestValidationSchemas } from "../../middlewares/validateRequest.js";
import { isUuid, trimText } from "../../utils/validation.js";
import { ALL_AUDIT_ACTIONS, type AuditAction } from "./constants.js";
import type { AuditLogFilters, AuditLogParams } from "./types.js";

const VALID_OUTCOMES = new Set<AuditOutcome>(["SUCCESS", "FAILURE", "DENIED"]);
const VALID_SEVERITIES = new Set<AuditSeverity>(["INFO", "WARNING", "CRITICAL"]);
const VALID_ACTIONS = new Set<string>(ALL_AUDIT_ACTIONS);

function singleQueryString(value: unknown): string {
  if (typeof value === "string") return value.trim();
  return "";
}

function parseOptionalUuid(value: unknown, fieldLabel: string): string | undefined {
  const raw = singleQueryString(value);
  if (!raw) return undefined;
  if (!isUuid(raw)) {
    throw new AppError(`Invalid ${fieldLabel} filter.`, 400, "INVALID_INPUT");
  }
  return raw;
}

function parseOptionalDate(value: unknown, fieldLabel: string, endOfDay = false): Date | undefined {
  const raw = singleQueryString(value);
  if (!raw) return undefined;

  const normalized =
    /^\d{4}-\d{2}-\d{2}$/.test(raw) && endOfDay
      ? `${raw}T23:59:59.999Z`
      : /^\d{4}-\d{2}-\d{2}$/.test(raw)
        ? `${raw}T00:00:00.000Z`
        : raw;

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(`Invalid ${fieldLabel} date filter.`, 400, "INVALID_INPUT");
  }
  return parsed;
}

export function parseAuditLogIdParams(rawParams: unknown): AuditLogParams {
  const params = (rawParams ?? {}) as Record<string, unknown>;
  const auditLogId = trimText(params.auditLogId);
  if (!isUuid(auditLogId)) {
    throw new AppError("The audit log identifier is invalid.", 400, "INVALID_INPUT");
  }
  return { auditLogId };
}

export function parseAuditLogFilters(rawQuery: unknown): AuditLogFilters {
  const query = (rawQuery ?? {}) as Record<string, unknown>;

  const rawPage = singleQueryString(query.page);
  const page = rawPage ? Number.parseInt(rawPage, 10) : 1;
  if (!Number.isInteger(page) || page < 1) {
    throw new AppError("Page must be a positive integer.", 400, "INVALID_INPUT");
  }

  const rawLimit = singleQueryString(query.limit);
  const limit = rawLimit ? Number.parseInt(rawLimit, 10) : 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new AppError("Limit must be an integer between 1 and 100.", 400, "INVALID_INPUT");
  }

  const searchRaw = singleQueryString(query.search);
  const search = searchRaw ? searchRaw.slice(0, 120) : undefined;

  const actionRaw = singleQueryString(query.action).toUpperCase();
  if (actionRaw && !VALID_ACTIONS.has(actionRaw)) {
    throw new AppError("Invalid audit action filter.", 400, "INVALID_INPUT");
  }

  const resourceTypeRaw = singleQueryString(query.resourceType).toUpperCase();
  if (resourceTypeRaw && !/^[A-Z0-9_]{2,64}$/.test(resourceTypeRaw)) {
    throw new AppError("Invalid resource type filter.", 400, "INVALID_INPUT");
  }

  const outcomeRaw = singleQueryString(query.outcome).toUpperCase() as AuditOutcome | "";
  if (outcomeRaw && !VALID_OUTCOMES.has(outcomeRaw as AuditOutcome)) {
    throw new AppError("Invalid audit outcome filter.", 400, "INVALID_INPUT");
  }

  const severityRaw = singleQueryString(query.severity).toUpperCase() as AuditSeverity | "";
  if (severityRaw && !VALID_SEVERITIES.has(severityRaw as AuditSeverity)) {
    throw new AppError("Invalid audit severity filter.", 400, "INVALID_INPUT");
  }

  const startDate = parseOptionalDate(query.startDate, "startDate", false);
  const endDate = parseOptionalDate(query.endDate, "endDate", true);
  if (startDate && endDate && startDate > endDate) {
    throw new AppError("startDate must be earlier than or equal to endDate.", 400, "INVALID_INPUT");
  }

  const sortOrderRaw = singleQueryString(query.sortOrder).toLowerCase();
  if (sortOrderRaw && sortOrderRaw !== "asc" && sortOrderRaw !== "desc") {
    throw new AppError("sortOrder must be asc or desc.", 400, "INVALID_INPUT");
  }

  return {
    page,
    limit,
    search,
    action: actionRaw ? (actionRaw as AuditAction) : undefined,
    actorUserId: parseOptionalUuid(query.actorUserId, "actorUserId"),
    organizationId: parseOptionalUuid(query.organizationId, "organizationId"),
    resourceType: resourceTypeRaw || undefined,
    outcome: outcomeRaw ? (outcomeRaw as AuditOutcome) : undefined,
    severity: severityRaw ? (severityRaw as AuditSeverity) : undefined,
    startDate,
    endDate,
    sortOrder: sortOrderRaw === "asc" ? "asc" : "desc",
  };
}

export const getPlatformAuditLogsSchema: RequestValidationSchemas<
  unknown,
  AuditLogFilters,
  unknown
> = {
  query: parseAuditLogFilters,
};

export const getPlatformAuditLogDetailSchema: RequestValidationSchemas<
  AuditLogParams,
  unknown,
  unknown
> = {
  params: parseAuditLogIdParams,
};
