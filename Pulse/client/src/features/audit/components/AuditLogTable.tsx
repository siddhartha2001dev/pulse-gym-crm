import type { AuditLogListItem } from "../types/audit.types";
import { formatAuditTimestamp } from "../utils/auditFormatters";

type AuditLogTableProps = {
  items: AuditLogListItem[];
  onSelect: (auditLogId: string) => void;
};

export function AuditLogTable({ items, onSelect }: AuditLogTableProps) {
  return (
    <div className="audit-table-wrap">
      <table className="audit-table">
        <thead>
          <tr>
            <th>Timestamp</th>
            <th>Action</th>
            <th>Performed by</th>
            <th>Resource</th>
            <th>Organization</th>
            <th>Outcome</th>
            <th>Severity</th>
            <th>
              <span className="sr-only">Details</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="audit-table-row" onClick={() => onSelect(item.id)}>
              <td className="audit-cell-time">{formatAuditTimestamp(item.createdAt)}</td>
              <td>
                <div className="audit-cell-primary">{item.actionLabel}</div>
                <div className="audit-cell-secondary">{item.action}</div>
              </td>
              <td>
                <div className="audit-cell-primary">
                  {item.actorDisplayName ?? (item.actorUserId ? "Authenticated user" : "System")}
                </div>
                {item.actorRole && <div className="audit-cell-secondary">{item.actorRole}</div>}
              </td>
              <td>
                <div className="audit-cell-primary">{item.resourceLabel ?? item.resourceType}</div>
                <div className="audit-cell-secondary">{item.resourceType}</div>
              </td>
              <td>{item.organizationName ?? "Platform"}</td>
              <td>
                <span className={`status-pill outcome-${item.outcome.toLowerCase()}`}>
                  {item.outcome}
                </span>
              </td>
              <td>
                <span className={`status-pill severity-${item.severity.toLowerCase()}`}>
                  {item.severity}
                </span>
              </td>
              <td className="audit-cell-actions">
                <button
                  className="text-button"
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelect(item.id);
                  }}
                >
                  View details
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
