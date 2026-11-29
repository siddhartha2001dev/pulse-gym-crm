export interface RedisConfig {
  url: string | undefined;
  enabled: boolean;
  environment: string;
  defaultTtlSeconds: number;
  connectTimeoutMs: number;
  commandTimeoutMs: number;
  maxRetries: number;
  maxPayloadBytes: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function sanitizeRedisUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) {
    return undefined;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.password) {
      parsed.password = "***";
    }
    if (parsed.username) {
      parsed.username = "***";
    }
    return parsed.toString();
  } catch {
    return "redis://***";
  }
}

export function loadRedisConfig(env: NodeJS.ProcessEnv = process.env): RedisConfig {
  const url = env.REDIS_URL?.trim() || undefined;
  const environment = (env.NODE_ENV?.trim() || "development").toLowerCase();
  const explicitEnabled = env.CACHE_ENABLED?.trim().toLowerCase();
  const allowInTest = env.REDIS_TEST_ENABLE?.trim().toLowerCase() === "true";
  const enabled =
    Boolean(url) && explicitEnabled !== "false" && (environment !== "test" || allowInTest);

  return {
    url,
    enabled,
    environment,
    defaultTtlSeconds: parsePositiveInt(env.CACHE_DEFAULT_TTL, 60),
    connectTimeoutMs: parsePositiveInt(env.REDIS_CONNECT_TIMEOUT_MS, 2000),
    commandTimeoutMs: parsePositiveInt(env.REDIS_COMMAND_TIMEOUT_MS, 1000),
    maxRetries: parsePositiveInt(env.REDIS_MAX_RETRIES, 3),
    maxPayloadBytes: parsePositiveInt(env.CACHE_MAX_PAYLOAD_BYTES, 512 * 1024),
  };
}
