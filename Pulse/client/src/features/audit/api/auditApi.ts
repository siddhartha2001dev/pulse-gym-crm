import { apiUrl, authenticatedFetch } from "../../../lib/apiClient";
import type {
  AuditFilterOptions,
  AuditLogDetail,
  AuditLogQuery,
  PaginatedAuditLogsResponse,
} from "../types/audit.types";

export class AuditApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
  }
}

export async function fetchPlatformAuditLogs(
  query: AuditLogQuery,
  signal?: AbortSignal,
): Promise<PaginatedAuditLogsResponse> {
  const params = new URLSearchParams({
    page: String(query.page),
    limit: String(query.limit),
    sortOrder: query.sortOrder,
  });

  if (query.search.trim()) params.set("search", query.search.trim());
  if (query.action) params.set("action", query.action);
  if (query.organizationId) params.set("organizationId", query.organizationId);
  if (query.resourceType) params.set("resourceType", query.resourceType);
  if (query.outcome) params.set("outcome", query.outcome);
  if (query.severity) params.set("severity", query.severity);
  if (query.startDate) params.set("startDate", query.startDate);
  if (query.endDate) params.set("endDate", query.endDate);

  const response = await authenticatedFetch(
    apiUrl(`/api/v1/platform/audit-logs?${params.toString()}`),
    { signal },
  );

  const body = (await response.json()) as {
    data?: PaginatedAuditLogsResponse["data"];
    pagination?: PaginatedAuditLogsResponse["pagination"];
    error?: { code?: string; message?: string };
  };

  if (!response.ok || !body.data || !body.pagination) {
    throw new AuditApiError(
      body.error?.message ?? "Unable to load audit logs.",
      response.status,
      body.error?.code,
    );
  }

  return { data: body.data, pagination: body.pagination };
}

export async function fetchPlatformAuditFilterOptions(
  signal?: AbortSignal,
): Promise<AuditFilterOptions> {
  const response = await authenticatedFetch(apiUrl("/api/v1/platform/audit-logs/filter-options"), {
    signal,
  });

  const body = (await response.json()) as {
    data?: AuditFilterOptions;
    error?: { code?: string; message?: string };
  };

  if (!response.ok || !body.data) {
    throw new AuditApiError(
      body.error?.message ?? "Unable to load audit filter options.",
      response.status,
      body.error?.code,
    );
  }

  return body.data;
}

export async function fetchPlatformAuditLogById(
  auditLogId: string,
  signal?: AbortSignal,
): Promise<AuditLogDetail> {
  const response = await authenticatedFetch(
    apiUrl(`/api/v1/platform/audit-logs/${encodeURIComponent(auditLogId)}`),
    { signal },
  );

  const body = (await response.json()) as {
    data?: AuditLogDetail;
    error?: { code?: string; message?: string };
  };

  if (!response.ok || !body.data) {
    throw new AuditApiError(
      body.error?.message ?? "Unable to load audit log details.",
      response.status,
      body.error?.code,
    );
  }

  return body.data;
}
