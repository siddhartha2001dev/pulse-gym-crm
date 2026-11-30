import { createClient } from "redis";
import { loadRedisConfig, sanitizeRedisUrl, type RedisConfig } from "../../config/redis.config.js";

function createConfiguredClient(config: RedisConfig, sanitizedUrl: string | undefined) {
  return createClient({
    url: config.url,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: config.connectTimeoutMs,
      reconnectStrategy(retries) {
        if (config.environment === "test" && retries >= config.maxRetries) {
          logCacheEvent("warn", "REDIS_RECONNECT_EXHAUSTED", {
            retries,
            maxRetries: config.maxRetries,
            url: sanitizedUrl,
          });
          return false;
        }
        return Math.min(150 * 2 ** Math.min(retries, 6), 15_000);
      },
    },
  });
}

type AppRedisClient = ReturnType<typeof createConfiguredClient>;
type ReadyListener = () => void;

let sharedClient: AppRedisClient | null = null;
let sharedConfig: RedisConfig = loadRedisConfig();
let connectPromise: Promise<AppRedisClient | null> | null = null;
let lastLoggedErrorKey = "";
let lastErrorLoggedAt = 0;
const readyListeners = new Set<ReadyListener>();

function logCacheEvent(
  level: "info" | "warn" | "error",
  event: string,
  metadata: Record<string, unknown> = {},
): void {
  const payload = {
    timestamp: new Date().toISOString(),
    event,
    ...metadata,
  };
  if (level === "error") {
    console.error("CACHE_EVENT", payload);
    return;
  }
  if (level === "warn") {
    console.warn("CACHE_EVENT", payload);
    return;
  }
  console.info("CACHE_EVENT", payload);
}

function logRateLimitedError(message: string): void {
  const now = Date.now();
  if (message === lastLoggedErrorKey && now - lastErrorLoggedAt < 10_000) {
    return;
  }
  lastLoggedErrorKey = message;
  lastErrorLoggedAt = now;
  logCacheEvent("warn", "REDIS_CLIENT_ERROR", { message });
}

export function registerRedisReadyListener(listener: ReadyListener): () => void {
  readyListeners.add(listener);
  return () => {
    readyListeners.delete(listener);
  };
}

export function getRedisConfigSnapshot(): RedisConfig {
  sharedConfig = loadRedisConfig();
  return sharedConfig;
}

export async function initializeRedisClient(): Promise<AppRedisClient | null> {
  const config = getRedisConfigSnapshot();
  if (!config.enabled || !config.url) {
    return null;
  }

  if (sharedClient?.isReady) {
    return sharedClient;
  }

  if (connectPromise) {
    return connectPromise;
  }

  const sanitizedUrl = sanitizeRedisUrl(config.url);
  const client = createConfiguredClient(config, sanitizedUrl);

  client.on("error", (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    logRateLimitedError(message);
  });

  client.on("ready", () => {
    logCacheEvent("info", "REDIS_READY", { url: sanitizedUrl });
    for (const listener of readyListeners) {
      try {
        listener();
      } catch {
        // Keep Redis ready handler resilient.
      }
    }
  });

  client.on("end", () => {
    logCacheEvent("info", "REDIS_DISCONNECTED", { url: sanitizedUrl });
  });

  sharedClient = client;
  connectPromise = client
    .connect()
    .then(() => client)
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      logCacheEvent("warn", "REDIS_INITIAL_CONNECT_FAILED", {
        url: sanitizedUrl,
        message,
        fallback: "postgresql",
      });
      if (sharedClient === client && !client.isOpen) {
        sharedClient = null;
      }
      return null;
    })
    .finally(() => {
      connectPromise = null;
    });

  return connectPromise;
}

export function getRedisClient(): AppRedisClient | null {
  const config = getRedisConfigSnapshot();
  if (!config.enabled || !config.url) {
    return null;
  }
  return sharedClient;
}

export async function disconnectRedisClient(): Promise<void> {
  const client = sharedClient;
  sharedClient = null;
  connectPromise = null;

  if (!client) {
    return;
  }

  try {
    if (client.isOpen) {
      await Promise.race([
        client.quit(),
        new Promise<void>((resolve) => setTimeout(resolve, 1000)),
      ]);
    }
  } catch {
    try {
      client.destroy();
    } catch {
      // Ignore cleanup errors during shutdown.
    }
  }
}
