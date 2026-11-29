const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;
const UUID_PATTERN = /^[0-9a-f-]{36}$/i;
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Trims a string value or returns an empty string for non-string inputs.
 */
export function trimText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Returns a trimmed, length-bounded optional string, or undefined if blank.
 */
export function optionalBoundedText(value: unknown, maxLength: number): string | undefined {
  const normalized = trimText(value);
  return normalized ? normalized.slice(0, maxLength) : undefined;
}

/**
 * Checks whether a normalized email string matches basic address syntax and length limits.
 */
export function isValidEmail(email: string): boolean {
  return Boolean(email) && email.length <= 320 && EMAIL_PATTERN.test(email);
}

/**
 * Checks whether a value matches a 36-character UUID format.
 */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/**
 * Checks whether a value matches a strict UUID v4 format.
 */
export function isUuidV4(value: string): boolean {
  return UUID_V4_PATTERN.test(value);
}
