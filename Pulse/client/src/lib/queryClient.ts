import { QueryClient } from "@tanstack/react-query";
import type { AuditLogQuery } from "../features/audit/types/audit.types";
import type { GymRole } from "./apiClient";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: false,
      refetchOnWindowFocus: true,
    },
    mutations: {
      retry: false,
    },
  },
});

export const queryKeys = {
  masterAdminContext: (userId?: string | null) => ["platform", userId ?? "anon", "me"] as const,
  platformGyms: (userId?: string | null) => ["platform", userId ?? "anon", "gyms"] as const,
  gymMembers: (userId: string | null | undefined, organizationId: string, role?: GymRole) =>
    ["tenant", userId ?? "anon", organizationId, role ?? "NONE", "members"] as const,
  gymTrainers: (userId: string | null | undefined, organizationId: string, role?: GymRole) =>
    ["tenant", userId ?? "anon", organizationId, role ?? "NONE", "trainers"] as const,
  auditFilterOptions: (userId?: string | null) =>
    ["platform", userId ?? "anon", "audit-filter-options"] as const,
  auditLogs: (userId: string | null | undefined, query: AuditLogQuery) =>
    ["platform", userId ?? "anon", "audit-logs", query] as const,
  auditLogDetail: (userId: string | null | undefined, auditLogId: string | null) =>
    ["platform", userId ?? "anon", "audit-log-detail", auditLogId ?? "none"] as const,
};
