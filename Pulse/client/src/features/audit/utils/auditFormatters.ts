import type { AuditLogQuery } from "../types/audit.types";

export const INITIAL_AUDIT_QUERY: AuditLogQuery = {
  page: 1,
  limit: 20,
  search: "",
  action: "",
  organizationId: "",
  resourceType: "",
  outcome: "",
  severity: "",
  startDate: "",
  endDate: "",
  sortOrder: "desc",
};

export function hasActiveAuditFilters(query: AuditLogQuery): boolean {
  return Boolean(
    query.search ||
    query.action ||
    query.organizationId ||
    query.resourceType ||
    query.outcome ||
    query.severity ||
    query.startDate ||
    query.endDate,
  );
}

export function formatAuditTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatAuditFieldLabel(field: string): string {
  return field
    .replaceAll(".", " · ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function flattenSnapshot(
  value: unknown,
  prefix = "",
  output: Record<string, string> = {},
): Record<string, string> {
  if (value === null || value === undefined) {
    if (prefix) output[prefix] = "—";
    return output;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    output[prefix || "value"] = String(value);
    return output;
  }
  if (Array.isArray(value)) {
    output[prefix || "items"] = value.length === 0 ? "[]" : value.map(String).join(", ");
    return output;
  }
  if (typeof value === "object") {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const nextKey = prefix ? `${prefix}.${key}` : key;
      if (nested !== null && typeof nested === "object" && !Array.isArray(nested)) {
        flattenSnapshot(nested, nextKey, output);
      } else {
        flattenSnapshot(nested, nextKey, output);
      }
    }
  }
  return output;
}

export type AuditDiffRow = {
  field: string;
  previous: string;
  updated: string;
};

export function buildAuditComparisonRows(
  previousValue: Record<string, unknown> | unknown[] | null,
  newValue: Record<string, unknown> | unknown[] | null,
): AuditDiffRow[] {
  const previousFlat = previousValue ? flattenSnapshot(previousValue) : {};
  const newFlat = newValue ? flattenSnapshot(newValue) : {};
  const keys = Array.from(new Set([...Object.keys(previousFlat), ...Object.keys(newFlat)]));

  return keys.map((key) => ({
    field: formatAuditFieldLabel(key),
    previous: previousFlat[key] ?? "—",
    updated: newFlat[key] ?? "—",
  }));
}
