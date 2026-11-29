import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { getAuthUserId } from "../../../lib/apiClient";
import { queryKeys } from "../../../lib/queryClient";
import {
  AuditApiError,
  fetchPlatformAuditFilterOptions,
  fetchPlatformAuditLogById,
  fetchPlatformAuditLogs,
} from "../api/auditApi";
import type { AuditLogQuery } from "../types/audit.types";
import { INITIAL_AUDIT_QUERY } from "../utils/auditFormatters";

const SEARCH_DEBOUNCE_MS = 250;

export function useAuditLogs() {
  const client = useQueryClient();
  const userId = getAuthUserId();
  const [query, setQuery] = useState<AuditLogQuery>(INITIAL_AUDIT_QUERY);
  const [debouncedSearch, setDebouncedSearch] = useState(INITIAL_AUDIT_QUERY.search);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(query.search);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query.search]);

  const effectiveQuery = useMemo<AuditLogQuery>(
    () => ({
      ...query,
      search: debouncedSearch,
    }),
    [query, debouncedSearch],
  );

  const filterOptionsQuery = useQuery({
    queryKey: queryKeys.auditFilterOptions(userId),
    queryFn: ({ signal }) => fetchPlatformAuditFilterOptions(signal),
    staleTime: 60_000,
  });

  const logsQuery = useQuery({
    queryKey: queryKeys.auditLogs(userId, effectiveQuery),
    queryFn: ({ signal }) => fetchPlatformAuditLogs(effectiveQuery, signal),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  const detailQuery = useQuery({
    queryKey: queryKeys.auditLogDetail(userId, selectedId),
    queryFn: ({ signal }) => fetchPlatformAuditLogById(selectedId!, signal),
    enabled: Boolean(selectedId),
    staleTime: 60_000,
  });

  const error = logsQuery.error
    ? logsQuery.error instanceof AuditApiError
      ? { message: logsQuery.error.message, status: logsQuery.error.status }
      : {
          message:
            logsQuery.error instanceof Error
              ? logsQuery.error.message
              : "Unable to load audit logs.",
        }
    : null;

  const detailError = detailQuery.error
    ? detailQuery.error instanceof Error
      ? detailQuery.error.message
      : "Unable to load audit log details."
    : null;

  const updateFilters = (patch: Partial<AuditLogQuery>) => {
    setQuery((prev) => ({
      ...prev,
      ...patch,
      page: patch.page ?? 1,
    }));
  };

  const resetFilters = () => {
    setQuery(INITIAL_AUDIT_QUERY);
    setDebouncedSearch(INITIAL_AUDIT_QUERY.search);
  };

  const refresh = () => {
    void client.invalidateQueries({ queryKey: queryKeys.auditLogs(userId, effectiveQuery) });
  };

  return {
    query,
    items: logsQuery.data?.data ?? [],
    pagination: logsQuery.data?.pagination ?? {
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 1,
    },
    filterOptions: filterOptionsQuery.data ?? null,
    loading: logsQuery.isPending,
    refreshing: logsQuery.isFetching && !logsQuery.isPending,
    error,
    selectedId,
    selectedDetail: detailQuery.data ?? null,
    detailLoading: detailQuery.isPending && Boolean(selectedId),
    detailError,
    updateFilters,
    resetFilters,
    refresh,
    openDetail: (id: string) => setSelectedId(id),
    closeDetail: () => setSelectedId(null),
  };
}
