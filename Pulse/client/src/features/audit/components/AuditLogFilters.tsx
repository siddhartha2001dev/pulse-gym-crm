import { type FormEvent, useState } from "react";
import type { AuditFilterOptions, AuditLogQuery } from "../types/audit.types";
import { hasActiveAuditFilters } from "../utils/auditFormatters";

type AuditLogFiltersProps = {
  query: AuditLogQuery;
  options: AuditFilterOptions | null;
  disabled?: boolean;
  onUpdate: (patch: Partial<AuditLogQuery>) => void;
  onReset: () => void;
  onRefresh: () => void;
};

export function AuditLogFilters({
  query,
  options,
  disabled,
  onUpdate,
  onReset,
  onRefresh,
}: AuditLogFiltersProps) {
  const [searchDraft, setSearchDraft] = useState(query.search);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onUpdate({ search: searchDraft.trim() });
  };

  const filtersActive = hasActiveAuditFilters(query);

  return (
    <section className="audit-controls" aria-label="Audit log filters">
      <div className="audit-toolbar">
        <form className="audit-search-form" onSubmit={submitSearch}>
          <label className="audit-search-label">
            <span className="sr-only">Search audit logs</span>
            <input
              type="search"
              placeholder="Search actor, resource, ID, or description…"
              value={searchDraft}
              onChange={(event) => {
                setSearchDraft(event.target.value);
                if (!event.target.value && query.search) {
                  onUpdate({ search: "" });
                }
              }}
              aria-label="Search audit logs"
            />
          </label>
          <button className="primary-button" type="submit" disabled={disabled}>
            Search
          </button>
        </form>
        <div className="audit-toolbar-actions">
          {filtersActive && (
            <button
              className="text-button muted-button"
              type="button"
              onClick={() => {
                setSearchDraft("");
                onReset();
              }}
              disabled={disabled}
            >
              Clear filters
            </button>
          )}
          <button className="text-button" type="button" onClick={onRefresh} disabled={disabled}>
            Refresh ↻
          </button>
        </div>
      </div>

      <div className="audit-filters-grid">
        <label>
          Action
          <select
            value={query.action}
            onChange={(event) => onUpdate({ action: event.target.value })}
            disabled={disabled}
          >
            <option value="">All actions</option>
            {(options?.actions ?? []).map((action) => (
              <option key={action.value} value={action.value}>
                {action.label}
              </option>
            ))}
          </select>
        </label>

        <label>
          Organization
          <select
            value={query.organizationId}
            onChange={(event) => onUpdate({ organizationId: event.target.value })}
            disabled={disabled}
          >
            <option value="">All organizations</option>
            {(options?.organizations ?? []).map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </select>
        </label>

        <label>
          Resource type
          <select
            value={query.resourceType}
            onChange={(event) => onUpdate({ resourceType: event.target.value })}
            disabled={disabled}
          >
            <option value="">All resources</option>
            {(options?.resourceTypes ?? []).map((resourceType) => (
              <option key={resourceType} value={resourceType}>
                {resourceType}
              </option>
            ))}
          </select>
        </label>

        <label>
          Outcome
          <select
            value={query.outcome}
            onChange={(event) => onUpdate({ outcome: event.target.value })}
            disabled={disabled}
          >
            <option value="">All outcomes</option>
            {(options?.outcomes ?? ["SUCCESS", "FAILURE", "DENIED"]).map((outcome) => (
              <option key={outcome} value={outcome}>
                {outcome}
              </option>
            ))}
          </select>
        </label>

        <label>
          Severity
          <select
            value={query.severity}
            onChange={(event) => onUpdate({ severity: event.target.value })}
            disabled={disabled}
          >
            <option value="">All severities</option>
            {(options?.severities ?? ["INFO", "WARNING", "CRITICAL"]).map((severity) => (
              <option key={severity} value={severity}>
                {severity}
              </option>
            ))}
          </select>
        </label>

        <label>
          From date
          <input
            type="date"
            value={query.startDate}
            onChange={(event) => onUpdate({ startDate: event.target.value })}
            disabled={disabled}
          />
        </label>

        <label>
          To date
          <input
            type="date"
            value={query.endDate}
            onChange={(event) => onUpdate({ endDate: event.target.value })}
            disabled={disabled}
          />
        </label>

        <label>
          Sort order
          <select
            value={query.sortOrder}
            onChange={(event) =>
              onUpdate({ sortOrder: event.target.value === "asc" ? "asc" : "desc" })
            }
            disabled={disabled}
          >
            <option value="desc">Newest first</option>
            <option value="asc">Oldest first</option>
          </select>
        </label>
      </div>
    </section>
  );
}
