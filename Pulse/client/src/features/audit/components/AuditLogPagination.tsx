import type { AuditLogsPagination } from "../types/audit.types";

type AuditLogPaginationProps = {
  pagination: AuditLogsPagination;
  disabled?: boolean;
  onPageChange: (page: number) => void;
  onLimitChange: (limit: number) => void;
};

export function AuditLogPagination({
  pagination,
  disabled,
  onPageChange,
  onLimitChange,
}: AuditLogPaginationProps) {
  const { page, limit, total, totalPages } = pagination;

  return (
    <div className="audit-pagination" aria-label="Audit log pagination">
      <div className="audit-pagination-summary">
        Showing page <strong>{page}</strong> of <strong>{totalPages}</strong> ({total} total
        {total === 1 ? " record" : " records"})
      </div>

      <div className="audit-pagination-controls">
        <label className="audit-page-size">
          Rows
          <select
            value={limit}
            onChange={(event) => onLimitChange(Number(event.target.value))}
            disabled={disabled}
          >
            <option value={10}>10</option>
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </label>

        <button
          className="text-button"
          type="button"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          ← Previous
        </button>
        <button
          className="text-button"
          type="button"
          disabled={disabled || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next →
        </button>
      </div>
    </div>
  );
}
