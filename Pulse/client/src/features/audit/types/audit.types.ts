export type AuditScope = "PLATFORM" | "TENANT";
export type AuditOutcome = "SUCCESS" | "FAILURE" | "DENIED";
export type AuditSeverity = "INFO" | "WARNING" | "CRITICAL";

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
  createdAt: string;
};

export type AuditLogDetail = AuditLogListItem & {
  previousValue: Record<string, unknown> | unknown[] | null;
  newValue: Record<string, unknown> | unknown[] | null;
  metadata: Record<string, unknown> | unknown[] | null;
  requestId: string | null;
};

export type AuditFilterOptions = {
  actions: Array<{ value: string; label: string }>;
  resourceTypes: string[];
  outcomes: AuditOutcome[];
  severities: AuditSeverity[];
  organizations: Array<{ id: string; name: string; slug: string | null }>;
};

export type AuditLogsPagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type AuditLogQuery = {
  page: number;
  limit: number;
  search: string;
  action: string;
  organizationId: string;
  resourceType: string;
  outcome: string;
  severity: string;
  startDate: string;
  endDate: string;
  sortOrder: "asc" | "desc";
};

export type PaginatedAuditLogsResponse = {
  data: AuditLogListItem[];
  pagination: AuditLogsPagination;
};
