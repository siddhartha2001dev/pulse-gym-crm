import type {
  AuditOutcome,
  AuditScope,
  AuditSeverity,
  Prisma,
} from "../../generated/prisma/client.js";
import type { AuditAction } from "./constants.js";

export type SafeAuditValue = Record<string, unknown> | unknown[];
export type SafeAuditMetadata = Record<string, unknown>;

export type RequestAuditContext = {
  requestId?: string;
  ipAddress?: string;
  userAgent?: string;
};

export type CreateAuditEventInput = {
  scope: AuditScope;
  organizationId?: string;
  actorUserId?: string;
  actorRole?: string;
  actorDisplayName?: string;
  action: AuditAction;
  resourceType: string;
  resourceId?: string;
  resourceLabel?: string;
  description?: string;
  previousValue?: SafeAuditValue;
  newValue?: SafeAuditValue;
  metadata?: SafeAuditMetadata;
  outcome?: AuditOutcome;
  severity?: AuditSeverity;
  requestId?: string;
  ipAddress?: string;
  userAgent?: string;
};

export type AuditLogFilters = {
  page: number;
  limit: number;
  search?: string;
  action?: AuditAction;
  actorUserId?: string;
  organizationId?: string;
  resourceType?: string;
  outcome?: AuditOutcome;
  severity?: AuditSeverity;
  startDate?: Date;
  endDate?: Date;
  sortOrder: "asc" | "desc";
};

export type AuditLogParams = {
  auditLogId: string;
};

export type AuditLogListItem = {
  id: string;
  scope: AuditScope;
  organizationId: string | null;
  organizationName: string | null;
  actorUserId: string | null;
  actorRole: string | null;
  actorDisplayName: string | null;
  action: string;
  actionLabel: string;
  resourceType: string;
  resourceId: string | null;
  resourceLabel: string | null;
  description: string | null;
  outcome: AuditOutcome;
  severity: AuditSeverity;
  createdAt: Date;
};

export type AuditLogDetail = AuditLogListItem & {
  previousValue: Prisma.JsonValue | null;
  newValue: Prisma.JsonValue | null;
  metadata: Prisma.JsonValue | null;
  requestId: string | null;
};

export type AuditFilterOptions = {
  actions: Array<{ value: string; label: string }>;
  resourceTypes: string[];
  outcomes: AuditOutcome[];
  severities: AuditSeverity[];
  organizations: Array<{ id: string; name: string; slug: string | null }>;
};

export type PaginatedAuditLogs = {
  data: AuditLogListItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};
