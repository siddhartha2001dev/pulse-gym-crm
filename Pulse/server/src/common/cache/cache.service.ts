import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { loadRedisConfig, type RedisConfig } from "../../config/redis.config.js";
import { getRedisClient } from "../../infrastructure/redis/redis.client.js";
import { CACHE_DEFAULTS } from "./cache.constants.js";
import type {
  CacheLoadOptions,
  CacheMetricsSnapshot,
  CacheNamespaceLoadOptions,
  RedisCommandClient,
} from "./cache.types.js";

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function applyTtlJitter(ttlSeconds: number, jitterRatio: number): number {
  const safeTtl = Math.max(1, Math.floor(ttlSeconds));
  if (jitterRatio <= 0) {
    return safeTtl;
  }
  const factor = 1 + (Math.random() * 2 - 1) * jitterRatio;
  return Math.max(1, Math.round(safeTtl * factor));
}

function safeJsonParse<T>(
  raw: string,
  dateFields?: ReadonlySet<string>,
  validate?: (value: unknown) => value is T,
): { ok: true; value: T } | { ok: false } {
  try {
    const parsed: unknown = JSON.parse(raw, (key, value: unknown) => {
      if (dateFields?.has(key) && typeof value === "string" && ISO_DATE_RE.test(value)) {
        const parsedDate = new Date(value);
        return Number.isNaN(parsedDate.getTime()) ? value : parsedDate;
      }
      return value;
    });

    if (validate && !validate(parsed)) {
      return { ok: false };
    }

    return { ok: true, value: parsed as T };
  } catch {
    return { ok: false };
  }
}

export interface CacheServiceDependencies {
  getClient: () => RedisCommandClient | null;
  getConfig: () => RedisConfig;
}

export class CacheService {
  private readonly getClient: () => RedisCommandClient | null;
  private readonly getConfig: () => RedisConfig;
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly latencySamples: number[] = [];

  private hits = 0;
  private misses = 0;
  private errors = 0;
  private fallbacks = 0;
  private invalidationFailures = 0;
  private lockAcquisitions = 0;
  private lockTimeouts = 0;
  private coalescedRequests = 0;
  private payloadSkips = 0;
  private lastErrorAt: string | null = null;
  private lastErrorMessage: string | null = null;

  constructor(deps: CacheServiceDependencies) {
    this.getClient = deps.getClient;
    this.getConfig = deps.getConfig;
  }

  private recordLatency(durationMs: number): void {
    this.latencySamples.push(durationMs);
    if (this.latencySamples.length > CACHE_DEFAULTS.LATENCY_SAMPLE_WINDOW) {
      this.latencySamples.shift();
    }
  }

  private recordError(operation: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.errors += 1;
    this.lastErrorAt = new Date().toISOString();
    this.lastErrorMessage = `${operation}: ${message}`;
    console.warn("CACHE_OPERATION_ERROR", {
      timestamp: this.lastErrorAt,
      operation,
      message,
    });
  }

  private async runRedisCommand<T>(
    operation: string,
    fn: (client: RedisCommandClient) => Promise<T>,
  ): Promise<{ ok: true; value: T } | { ok: false }> {
    const client = this.getClient();
    const config = this.getConfig();
    if (!config.enabled || !client?.isReady) {
      return { ok: false };
    }

    const start = performance.now();
    const timeoutMs = config.commandTimeoutMs || CACHE_DEFAULTS.COMMAND_TIMEOUT_MS;
    let timer: NodeJS.Timeout | undefined;
    try {
      const value = await Promise.race([
        fn(client),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Redis ${operation} timed out after ${timeoutMs}ms`)),
            timeoutMs,
          );
        }),
      ]);
      this.recordLatency(performance.now() - start);
      return { ok: true, value };
    } catch (error) {
      this.recordError(operation, error);
      return { ok: false };
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  private async readNamespaceVersion(namespaceKey: string): Promise<number | null> {
    const result = await this.runRedisCommand("get_namespace_version", (client) =>
      client.get(namespaceKey),
    );
    if (!result.ok) {
      return null;
    }
    if (!result.value) {
      return 1;
    }
    const parsed = Number.parseInt(result.value, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  }

  private async writeCacheValue<T>(
    key: string,
    value: T,
    ttlSeconds: number,
    jitterRatio: number,
    maxPayloadBytes: number,
    beforeWrite?: () => Promise<boolean>,
  ): Promise<void> {
    let serialized: string;
    try {
      serialized = JSON.stringify(value);
    } catch {
      return;
    }

    if (Buffer.byteLength(serialized, "utf8") > maxPayloadBytes) {
      this.payloadSkips += 1;
      return;
    }

    if (beforeWrite && !(await beforeWrite())) {
      return;
    }

    const ttlWithJitter = applyTtlJitter(ttlSeconds, jitterRatio);
    await this.runRedisCommand("set", (client) =>
      client.set(key, serialized, { EX: ttlWithJitter }),
    );
  }

  private async loadAndPopulate<T>(
    options: CacheLoadOptions<T>,
    beforeWrite?: () => Promise<boolean>,
  ): Promise<T> {
    const jitterRatio = options.jitterRatio ?? CACHE_DEFAULTS.JITTER_RATIO;
    const lockTtlMs = options.lockTtlMs ?? CACHE_DEFAULTS.LOCK_TTL_MS;
    const lockWaitMs = options.lockWaitMs ?? CACHE_DEFAULTS.LOCK_WAIT_MS;
    const maxPayloadBytes =
      options.maxPayloadBytes ??
      this.getConfig().maxPayloadBytes ??
      CACHE_DEFAULTS.MAX_PAYLOAD_BYTES;

    const lockKey = `lock:${options.key}`;
    const lockToken = randomUUID();
    const lockAttempt = await this.runRedisCommand("acquire_lock", (client) =>
      client.set(lockKey, lockToken, { NX: true, PX: lockTtlMs }),
    );

    if (lockAttempt.ok && lockAttempt.value === "OK") {
      this.lockAcquisitions += 1;
      try {
        const freshValue = await options.loader();
        await this.writeCacheValue(
          options.key,
          freshValue,
          options.ttlSeconds,
          jitterRatio,
          maxPayloadBytes,
          beforeWrite,
        );
        return freshValue;
      } finally {
        await this.runRedisCommand("release_lock", (client) =>
          client.eval(RELEASE_LOCK_LUA, { keys: [lockKey], arguments: [lockToken] }),
        );
      }
    }

    if (lockAttempt.ok && lockAttempt.value === null) {
      const deadline = Date.now() + lockWaitMs;
      while (Date.now() < deadline) {
        await delay(CACHE_DEFAULTS.LOCK_POLL_INTERVAL_MS);
        const pollResult = await this.runRedisCommand("poll_get", (client) =>
          client.get(options.key),
        );
        if (pollResult.ok && pollResult.value !== null) {
          const parsed = safeJsonParse(pollResult.value, options.dateFields, options.validate);
          if (parsed.ok) {
            this.coalescedRequests += 1;
            return parsed.value;
          }
        }
      }
      this.lockTimeouts += 1;
    } else if (!lockAttempt.ok) {
      this.fallbacks += 1;
    }

    const fallbackValue = await options.loader();
    await this.writeCacheValue(
      options.key,
      fallbackValue,
      options.ttlSeconds,
      jitterRatio,
      maxPayloadBytes,
      beforeWrite,
    );
    return fallbackValue;
  }

  async getOrLoad<T>(
    options: CacheLoadOptions<T>,
    beforeWrite?: () => Promise<boolean>,
  ): Promise<T> {
    const config = this.getConfig();
    const client = this.getClient();

    if (!config.enabled) {
      return options.loader();
    }

    if (!client?.isReady) {
      this.fallbacks += 1;
      return options.loader();
    }

    const readResult = await this.runRedisCommand("get", (redis) => redis.get(options.key));
    if (!readResult.ok) {
      this.fallbacks += 1;
      return options.loader();
    }

    if (readResult.value !== null) {
      const parsed = safeJsonParse(readResult.value, options.dateFields, options.validate);
      if (parsed.ok) {
        this.hits += 1;
        return parsed.value;
      }
      this.errors += 1;
      await this.runRedisCommand("del_corrupt", (redis) => redis.del(options.key));
    }

    this.misses += 1;

    const existingInFlight = this.inFlight.get(options.key) as Promise<T> | undefined;
    if (existingInFlight) {
      this.coalescedRequests += 1;
      return existingInFlight;
    }

    const loadPromise = this.loadAndPopulate(options, beforeWrite).finally(() => {
      this.inFlight.delete(options.key);
    });
    this.inFlight.set(options.key, loadPromise);
    return loadPromise;
  }

  async getOrLoadVersioned<T>(options: CacheNamespaceLoadOptions<T>): Promise<T> {
    const config = this.getConfig();
    const client = this.getClient();

    if (!config.enabled) {
      return options.loader();
    }

    if (!client?.isReady) {
      this.fallbacks += 1;
      return options.loader();
    }

    const version = await this.readNamespaceVersion(options.namespaceKey);
    if (version === null) {
      this.fallbacks += 1;
      return options.loader();
    }

    const key = options.buildKey(version);
    return this.getOrLoad(
      {
        key,
        ttlSeconds: options.ttlSeconds,
        jitterRatio: options.jitterRatio,
        lockTtlMs: options.lockTtlMs,
        lockWaitMs: options.lockWaitMs,
        maxPayloadBytes: options.maxPayloadBytes,
        dateFields: options.dateFields,
        validate: options.validate,
        loader: options.loader,
      },
      async () => {
        const currentVersion = await this.readNamespaceVersion(options.namespaceKey);
        return currentVersion === version;
      },
    );
  }

  async invalidateNamespaces(namespaceKeys: readonly string[]): Promise<void> {
    const config = this.getConfig();
    if (!config.enabled || namespaceKeys.length === 0) {
      return;
    }

    const uniqueKeys = Array.from(new Set(namespaceKeys));
    await Promise.all(
      uniqueKeys.map(async (namespaceKey) => {
        const result = await this.runRedisCommand("incr_namespace", (client) =>
          client.incr(namespaceKey),
        );
        if (!result.ok) {
          this.invalidationFailures += 1;
        }
      }),
    );
  }

  async deleteKeys(keys: readonly string[]): Promise<void> {
    const config = this.getConfig();
    if (!config.enabled || keys.length === 0) {
      return;
    }
    const result = await this.runRedisCommand("del_keys", (client) =>
      client.del(Array.from(new Set(keys))),
    );
    if (!result.ok) {
      this.invalidationFailures += 1;
    }
  }

  getMetricsSnapshot(): CacheMetricsSnapshot {
    const config = this.getConfig();
    const client = this.getClient();
    const totalReads = this.hits + this.misses;
    const sortedLatencies = [...this.latencySamples].sort((a, b) => a - b);
    const sum = sortedLatencies.reduce((acc, value) => acc + value, 0);
    const p95Index = Math.max(0, Math.ceil(sortedLatencies.length * 0.95) - 1);

    return {
      enabled: config.enabled,
      connected: Boolean(client?.isReady),
      hits: this.hits,
      misses: this.misses,
      hitRatio: totalReads > 0 ? Number((this.hits / totalReads).toFixed(4)) : 0,
      errors: this.errors,
      fallbacks: this.fallbacks,
      invalidationFailures: this.invalidationFailures,
      lockAcquisitions: this.lockAcquisitions,
      lockTimeouts: this.lockTimeouts,
      coalescedRequests: this.coalescedRequests,
      payloadSkips: this.payloadSkips,
      lastErrorAt: this.lastErrorAt,
      lastErrorMessage: this.lastErrorMessage,
      commandLatencyMs: {
        samples: sortedLatencies.length,
        avg: sortedLatencies.length > 0 ? Number((sum / sortedLatencies.length).toFixed(2)) : 0,
        max:
          sortedLatencies.length > 0
            ? Number((sortedLatencies[sortedLatencies.length - 1] ?? 0).toFixed(2))
            : 0,
        p95: sortedLatencies.length > 0 ? Number((sortedLatencies[p95Index] ?? 0).toFixed(2)) : 0,
      },
    };
  }

  resetMetrics(): void {
    this.hits = 0;
    this.misses = 0;
    this.errors = 0;
    this.fallbacks = 0;
    this.invalidationFailures = 0;
    this.lockAcquisitions = 0;
    this.lockTimeouts = 0;
    this.coalescedRequests = 0;
    this.payloadSkips = 0;
    this.lastErrorAt = null;
    this.lastErrorMessage = null;
    this.latencySamples.length = 0;
  }
}

export function createCacheService(deps: CacheServiceDependencies): CacheService {
  return new CacheService(deps);
}

export const cacheService = new CacheService({
  getClient: () => getRedisClient(),
  getConfig: () => loadRedisConfig(),
});
