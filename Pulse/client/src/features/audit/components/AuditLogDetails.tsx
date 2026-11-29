import { useEffect, useRef } from "react";
import type { AuditLogDetail } from "../types/audit.types";
import { buildAuditComparisonRows, formatAuditTimestamp } from "../utils/auditFormatters";

type AuditLogDetailsProps = {
  open: boolean;
  detail: AuditLogDetail | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
};

export function AuditLogDetails({ open, detail, loading, error, onClose }: AuditLogDetailsProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const comparisonRows = detail
    ? buildAuditComparisonRows(detail.previousValue, detail.newValue)
    : [];

  return (
    <div
      className="audit-drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        className="audit-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="audit-detail-heading"
      >
        <div className="audit-drawer-header">
          <div>
            <p className="eyebrow">Read-only audit event</p>
            <h2 id="audit-detail-heading">{detail?.actionLabel ?? "Audit log details"}</h2>
          </div>
          <button
            ref={closeButtonRef}
            className="text-button muted-button"
            type="button"
            onClick={onClose}
            aria-label="Close audit details"
          >
            Close ✕
          </button>
        </div>

        {loading ? (
          <p className="directory-empty">Loading audit details…</p>
        ) : error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : !detail ? (
          <p className="directory-empty">Audit record details are unavailable.</p>
        ) : (
          <div className="audit-drawer-body">
            {detail.description && <p className="audit-detail-description">{detail.description}</p>}

            <dl className="audit-detail-grid">
              <div>
                <dt>Event ID</dt>
                <dd className="audit-mono">{detail.id}</dd>
              </div>
              <div>
                <dt>Action code</dt>
                <dd className="audit-mono">{detail.action}</dd>
              </div>
              <div>
                <dt>Timestamp</dt>
                <dd>{formatAuditTimestamp(detail.createdAt)}</dd>
              </div>
              <div>
                <dt>Actor</dt>
                <dd>{detail.actorDisplayName ?? detail.actorUserId ?? "System"}</dd>
              </div>
              <div>
                <dt>Actor role</dt>
                <dd>{detail.actorRole ?? "—"}</dd>
              </div>
              <div>
                <dt>Affected organization</dt>
                <dd>{detail.organizationName ?? detail.organizationId ?? "Platform"}</dd>
              </div>
              <div>
                <dt>Resource type</dt>
                <dd>{detail.resourceType}</dd>
              </div>
              <div>
                <dt>Resource identifier</dt>
                <dd className="audit-mono">{detail.resourceId ?? "—"}</dd>
              </div>
              <div>
                <dt>Outcome</dt>
                <dd>
                  <span className={`status-pill outcome-${detail.outcome.toLowerCase()}`}>
                    {detail.outcome}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Severity</dt>
                <dd>
                  <span className={`status-pill severity-${detail.severity.toLowerCase()}`}>
                    {detail.severity}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Request correlation ID</dt>
                <dd className="audit-mono">{detail.requestId ?? "—"}</dd>
              </div>
            </dl>

            <section className="audit-diff-section" aria-labelledby="audit-changes-heading">
              <h3 id="audit-changes-heading">Before / after changes</h3>
              {comparisonRows.length === 0 ? (
                <p className="directory-empty">
                  No before/after field snapshot was recorded for this event.
                </p>
              ) : (
                <table className="audit-diff-table">
                  <thead>
                    <tr>
                      <th>Field</th>
                      <th>Previous</th>
                      <th>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparisonRows.map((row) => (
                      <tr key={row.field}>
                        <td>{row.field}</td>
                        <td>{row.previous}</td>
                        <td>{row.updated}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        )}
      </aside>
    </div>
  );
}
