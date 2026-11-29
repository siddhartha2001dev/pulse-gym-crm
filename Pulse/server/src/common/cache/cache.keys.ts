import { createHash } from "node:crypto";
import { CACHE_KEY_VERSION, CACHE_PREFIX } from "./cache.constants.js";

function getCacheEnv(environment?: string): string {
  const raw = (environment ?? process.env.NODE_ENV ?? "development").trim().toLowerCase();
  return raw.replace(/[^a-z0-9_-]/g, "") || "development";
}

function normalizeIdentifier(label: string, value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`Cache key requires a non-empty ${label}.`);
  }
  return trimmed.replace(/[:\s]+/g, "_");
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    const normalized: Record<string, unknown> = {};
    for (const [key, entryValue] of entries) {
      normalized[key] = canonicalizeValue(entryValue);
    }
    return normalized;
  }
  return value;
}

export function hashQueryParams(params: Record<string, unknown> = {}): string {
  const canonical = JSON.stringify(canonicalizeValue(params));
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

export function platformGymsNamespaceKey(environment?: string): string {
  const env = getCacheEnv(environment);
  return `${CACHE_PREFIX}:${env}:${CACHE_KEY_VERSION}:platform:gyms:ns`;
}

export function platformGymsListKey(
  version: number,
  queryParams: Record<string, unknown> = {},
  environment?: string,
): string {
  const env = getCacheEnv(environment);
  const queryHash = hashQueryParams(queryParams);
  return `${CACHE_PREFIX}:${env}:${CACHE_KEY_VERSION}:platform:gyms:v${version}:list:${queryHash}`;
}

export function tenantMembersNamespaceKey(organizationId: string, environment?: string): string {
  const env = getCacheEnv(environment);
  const orgSegment = normalizeIdentifier("organizationId", organizationId);
  return `${CACHE_PREFIX}:${env}:${CACHE_KEY_VERSION}:tenant:${orgSegment}:members:ns`;
}

export function tenantMembersListKey(
  organizationId: string,
  version: number,
  queryParams: Record<string, unknown> = {},
  environment?: string,
): string {
  const env = getCacheEnv(environment);
  const orgSegment = normalizeIdentifier("organizationId", organizationId);
  const queryHash = hashQueryParams(queryParams);
  return `${CACHE_PREFIX}:${env}:${CACHE_KEY_VERSION}:tenant:${orgSegment}:members:v${version}:list:${queryHash}`;
}

export function tenantTrainersNamespaceKey(organizationId: string, environment?: string): string {
  const env = getCacheEnv(environment);
  const orgSegment = normalizeIdentifier("organizationId", organizationId);
  return `${CACHE_PREFIX}:${env}:${CACHE_KEY_VERSION}:tenant:${orgSegment}:trainers:ns`;
}

export function tenantTrainersListKey(
  organizationId: string,
  version: number,
  queryParams: Record<string, unknown> = {},
  environment?: string,
): string {
  const env = getCacheEnv(environment);
  const orgSegment = normalizeIdentifier("organizationId", organizationId);
  const queryHash = hashQueryParams(queryParams);
  return `${CACHE_PREFIX}:${env}:${CACHE_KEY_VERSION}:tenant:${orgSegment}:trainers:v${version}:list:${queryHash}`;
}
