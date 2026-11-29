import type { Prisma } from "../../generated/prisma/client.js";

const SENSITIVE_KEY_FRAGMENTS = [
  "password",
  "passhash",
  "token",
  "secret",
  "cookie",
  "authorization",
  "apikey",
  "api_key",
  "credential",
  "privatekey",
  "private_key",
  "connectionstring",
  "database_url",
  "databaseurl",
  "cardnumber",
  "card_number",
  "cvv",
  "cvc",
  "pan",
  "medical",
  "injury",
  "diagnosis",
  "inviteurl",
  "invite_url",
];

const MAX_DEPTH = 5;
const MAX_KEYS = 50;
const MAX_ARRAY_ITEMS = 50;
const MAX_STRING_LENGTH = 500;
const MAX_SNAPSHOT_BYTES = 8 * 1024;

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9_]/g, "");
  return SENSITIVE_KEY_FRAGMENTS.some((fragment) => normalized.includes(fragment));
}

function sanitizeString(value: string): string {
  const trimmed = value.trim();
  if (/^bearer\s+/i.test(trimmed) || /^postgres(?:ql)?:\/\//i.test(trimmed)) {
    return "[REDACTED]";
  }
  return trimmed.length > MAX_STRING_LENGTH ? `${trimmed.slice(0, MAX_STRING_LENGTH)}…` : trimmed;
}

function sanitizeNode(value: unknown, depth: number): Prisma.InputJsonValue | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") return sanitizeString(value);
  if (value instanceof Date) return value.toISOString();

  if (depth >= MAX_DEPTH) {
    return "[TRUNCATED]";
  }

  if (Array.isArray(value)) {
    const items: Prisma.InputJsonValue[] = [];
    for (const item of value.slice(0, MAX_ARRAY_ITEMS)) {
      const sanitized = sanitizeNode(item, depth + 1);
      if (sanitized !== undefined) {
        items.push(sanitized);
      }
    }
    return items;
  }

  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).slice(0, MAX_KEYS);
    const result: Record<string, Prisma.InputJsonValue> = {};
    for (const [key, entryValue] of entries) {
      if (isSensitiveKey(key)) {
        continue;
      }
      const sanitized = sanitizeNode(entryValue, depth + 1);
      if (sanitized !== undefined) {
        result[key] = sanitized;
      }
    }
    return result;
  }

  return undefined;
}

/**
 * Picks an explicit allowlist of non-sensitive fields from an object before audit persistence.
 */
export function pickAllowedAuditFields<T extends Record<string, unknown>>(
  source: T,
  allowedKeys: readonly (keyof T)[],
): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const key of allowedKeys) {
    if (key in source && source[key] !== undefined && !isSensitiveKey(String(key))) {
      picked[String(key)] = source[key];
    }
  }
  return picked;
}

/**
 * Recursively strips sensitive keys/values and enforces bounded payload sizes for audit snapshots.
 */
export function sanitizeAuditPayload(
  value: unknown,
  maxBytes = MAX_SNAPSHOT_BYTES,
): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  const sanitized = sanitizeNode(value, 0);
  if (sanitized === undefined) return undefined;

  if (
    typeof sanitized === "object" &&
    !Array.isArray(sanitized) &&
    Object.keys(sanitized).length === 0
  ) {
    return undefined;
  }

  const serialized = JSON.stringify(sanitized);
  if (Buffer.byteLength(serialized, "utf8") > maxBytes) {
    return {
      truncated: true,
      note: "Audit payload exceeded maximum safe size.",
    };
  }

  return sanitized;
}
