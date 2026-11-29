export const CACHE_PREFIX = "pulse";
export const CACHE_KEY_VERSION = "v1";

/**
 * Domain TTL defaults (seconds) aligned with PULSE CRM staleness tolerance.
 */
export const CACHE_TTLS = {
  PLATFORM_GYMS_LIST: 60,
  PLATFORM_GYM_DETAIL: 60,
  TENANT_MEMBERS_LIST: 30,
  TENANT_TRAINERS_LIST: 60,
} as const;

export const CACHE_DEFAULTS = {
  JITTER_RATIO: 0.1,
  LOCK_TTL_MS: 3000,
  LOCK_WAIT_MS: 120,
  LOCK_POLL_INTERVAL_MS: 20,
  COMMAND_TIMEOUT_MS: 1000,
  MAX_PAYLOAD_BYTES: 512 * 1024,
  LATENCY_SAMPLE_WINDOW: 200,
} as const;

/**
 * Security & privacy guardrails: these entities must never be cached in Redis.
 */
export const NON_CACHEABLE_DATASETS = [
  "passwords",
  "password_hashes",
  "access_tokens",
  "refresh_tokens",
  "invitation_tokens",
  "auth_sessions",
  "rbac_decisions",
  "member_trainer_assignments",
  "entitlements",
  "payments",
  "attendance",
  "medical_records",
  "audit_logs",
] as const;
