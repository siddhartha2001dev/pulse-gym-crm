import { AuditLogDetails } from "../../../features/audit/components/AuditLogDetails";
import { AuditLogFilters } from "../../../features/audit/components/AuditLogFilters";
import { AuditLogPagination } from "../../../features/audit/components/AuditLogPagination";
import { AuditLogTable } from "../../../features/audit/components/AuditLogTable";
import { useAuditLogs } from "../../../features/audit/hooks/useAuditLogs";
import { hasActiveAuditFilters } from "../../../features/audit/utils/auditFormatters";

export function AuditLogsPage() {
  const {
    query,
    items,
    pagination,
    filterOptions,
    loading,
    refreshing,
    error,
    selectedId,
    selectedDetail,
    detailLoading,
    detailError,
    updateFilters,
    resetFilters,
    refresh,
    openDetail,
    closeDetail,
  } = useAuditLogs();

  const filtersActive = hasActiveAuditFilters(query);

  return (
    <div className="audit-page">
      <AuditLogFilters
        query={query}
        options={filterOptions}
        disabled={loading || refreshing}
        onUpdate={updateFilters}
        onReset={resetFilters}
        onRefresh={refresh}
      />

      <section className="gym-directory audit-directory" aria-label="Platform audit log history">
        {refreshing && !loading && (
          <p className="audit-refresh-note" role="status">
            Refreshing audit records…
          </p>
        )}

        {loading ? (
          <p className="directory-empty">Loading platform audit logs…</p>
        ) : error ? (
          <div className="audit-error-state" role="alert">
            <p className="form-error">
              {error.status === 401 || error.status === 403
                ? `Unauthorized: ${error.message}`
                : error.message}
            </p>
            <button className="text-button" type="button" onClick={refresh}>
              Retry
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="audit-empty-state">
            <p className="directory-empty">
              {filtersActive
                ? "No audit logs matched the active filters."
                : "No platform audit events have been recorded yet."}
            </p>
            {filtersActive && (
              <button className="text-button" type="button" onClick={resetFilters}>
                Clear all filters
              </button>
            )}
          </div>
        ) : (
          <>
            <AuditLogTable items={items} onSelect={openDetail} />
            <AuditLogPagination
              pagination={pagination}
              disabled={refreshing}
              onPageChange={(page) => updateFilters({ page })}
              onLimitChange={(limit) => updateFilters({ limit, page: 1 })}
            />
          </>
        )}
      </section>

      <AuditLogDetails
        open={Boolean(selectedId)}
        detail={selectedDetail}
        loading={detailLoading}
        error={detailError}
        onClose={closeDetail}
      />
    </div>
  );
}
