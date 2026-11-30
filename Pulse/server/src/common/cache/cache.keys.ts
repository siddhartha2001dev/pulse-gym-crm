import { createHash } from "node:crypto";
import { CACHE_KEY_VERSION, CACHE_PREFIX } from "./cache.constants.js";

function getCacheEnv(environment?: string): string {
  const raw = (environment ?? process.env.NODE_ENV ?? "development").trim().toLowerCase();
  return raw.replace(/[^a-z0-9_-]/g, "") || "development";
}

function normalizeSegment(label: string, value: string): string {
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
  return `${CACHE_PREFIX}:${env}:${CACHE_KEY_VERSION}:platform:gyms:generation`;
}

export function platformGymsListKey(
  generation: string,
  queryParams: Record<string, unknown> = {},
  scope = "PLATFORM_ADMIN",
  environment?: string,
): string {
  const env = getCacheEnv(environment);
  const generationSegment = normalizeSegment("generation", generation);
  const scopeSegment = normalizeSegment("scope", scope);
  const queryHash = hashQueryParams(queryParams);
  return `${CACHE_PREFIX}:${env}:${CACHE_KEY_VERSION}:platform:gyms:g:${generationSegment}:s:${scopeSegment}:list:${queryHash}`;
}

export function tenantMembersNamespaceKey(organizationId: string, environment?: string): string {
  const env = getCacheEnv(environment);
  const orgSegment = normalizeSegment("organizationId", organizationId);
  return `${CACHE_PREFIX}:${env}:${CACHE_KEY_VERSION}:tenant:${orgSegment}:members:generation`;
}

export function tenantMembersListKey(
  organizationId: string,
  generation: string,
  queryParams: Record<string, unknown> = {},
  scope = "DEFAULT",
  environment?: string,
): string {
  const env = getCacheEnv(environment);
  const orgSegment = normalizeSegment("organizationId", organizationId);
  const generationSegment = normalizeSegment("generation", generation);
  const scopeSegment = normalizeSegment("scope", scope);
  const queryHash = hashQueryParams(queryParams);
  return `${CACHE_PREFIX}:${env}:${CACHE_KEY_VERSION}:tenant:${orgSegment}:members:g:${generationSegment}:s:${scopeSegment}:list:${queryHash}`;
}

export function tenantTrainersNamespaceKey(organizationId: string, environment?: string): string {
  const env = getCacheEnv(environment);
  const orgSegment = normalizeSegment("organizationId", organizationId);
  return `${CACHE_PREFIX}:${env}:${CACHE_KEY_VERSION}:tenant:${orgSegment}:trainers:generation`;
}

export function tenantTrainersListKey(
  organizationId: string,
  generation: string,
  queryParams: Record<string, unknown> = {},
  scope = "DEFAULT",
  environment?: string,
): string {
  const env = getCacheEnv(environment);
  const orgSegment = normalizeSegment("organizationId", organizationId);
  const generationSegment = normalizeSegment("generation", generation);
  const scopeSegment = normalizeSegment("scope", scope);
  const queryHash = hashQueryParams(queryParams);
  return `${CACHE_PREFIX}:${env}:${CACHE_KEY_VERSION}:tenant:${orgSegment}:trainers:g:${generationSegment}:s:${scopeSegment}:list:${queryHash}`;
}
