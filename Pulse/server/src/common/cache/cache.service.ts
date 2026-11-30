import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { loadRedisConfig, type RedisConfig } from "../../config/redis.config.js";
import {
  getRedisClient,
  registerRedisReadyListener,
} from "../../infrastructure/redis/redis.client.js";
import { CACHE_DEFAULTS, CACHE_TTLS } from "./cache.constants.js";
import { CacheMetricsTracker } from "./cache.metrics.js";
import { NamespaceGenerationManager } from "./cache.namespace.js";
import type {
  CacheLoadOptions,
  CacheMetricsSnapshot,
  CacheNamespaceLoadOptions,
  CircuitBreakerState,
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

interface PendingInvalidationEntry {
  namespaceKey: string;
  namespaceTtlSeconds: number;
  queuedAt: string;
  attempts: number;
  lastError: string;
}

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
  circuitFailureThreshold?: number;
  circuitOpenMs?: number;
}

export class CacheService {
  private readonly getClient: () => RedisCommandClient | null;
  private readonly getConfig: () => RedisConfig;
  private readonly circuitFailureThreshold: number;
  private readonly circuitOpenMs: number;
  private readonly metrics = new CacheMetricsTracker();
  private readonly namespaces: NamespaceGenerationManager;
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly pendingInvalidations = new Map<string, PendingInvalidationEntry>();

  private circuitState: CircuitBreakerState = "CLOSED";
  private consecutiveFailures = 0;
  private openUntilMs: number | null = null;
  private lastLoggedErrorKey = "";
  private lastLoggedErrorAt = 0;
  private reconciling = false;

  constructor(deps: CacheServiceDependencies) {
    this.getClient = deps.getClient;
    this.getConfig = deps.getConfig;
    this.circuitFailureThreshold =
      deps.circuitFailureThreshold ?? CACHE_DEFAULTS.CIRCUIT_FAILURE_THRESHOLD;
    this.circuitOpenMs = deps.circuitOpenMs ?? CACHE_DEFAULTS.CIRCUIT_OPEN_MS;
    this.namespaces = new NamespaceGenerationManager(
      (operation, fn) => this.runRedisCommand(operation, fn),
      this.metrics,
    );
  }

  private logRateLimitedError(operation: string, message: string): void {
    const now = Date.now();
    const errorKey = `${operation}:${message}`;
    if (errorKey === this.lastLoggedErrorKey && now - this.lastLoggedErrorAt < 10_000) {
      return;
    }
    this.lastLoggedErrorKey = errorKey;
    this.lastLoggedErrorAt = now;
    console.warn("CACHE_OPERATION_ERROR", {
      timestamp: new Date(now).toISOString(),
      operation,
      message,
    });
  }

  private evaluateCircuitState(): CircuitBreakerState {
    if (this.circuitState === "OPEN" && this.openUntilMs !== null) {
      if (Date.now() >= this.openUntilMs) {
        this.circuitState = "HALF_OPEN";
      }
    }
    return this.circuitState;
  }

  private recordCircuitSuccess(): void {
    this.consecutiveFailures = 0;
    this.circuitState = "CLOSED";
    this.openUntilMs = null;
  }

  private recordCircuitFailure(): void {
    this.consecutiveFailures += 1;
    if (
      this.circuitState === "HALF_OPEN" ||
      this.consecutiveFailures >= this.circuitFailureThreshold
    ) {
      this.circuitState = "OPEN";
      this.openUntilMs = Date.now() + this.circuitOpenMs;
    }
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

    if (this.evaluateCircuitState() === "OPEN") {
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
      this.metrics.recordLatency(performance.now() - start);
      this.recordCircuitSuccess();
      return { ok: true, value };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.metrics.recordError(operation, message);
      this.recordCircuitFailure();
      this.logRateLimitedError(operation, message);
      return { ok: false };
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  private queuePendingInvalidation(
    namespaceKey: string,
    namespaceTtlSeconds: number,
    lastError: string,
  ): void {
    const existing = this.pendingInvalidations.get(namespaceKey);
    if (!existing && this.pendingInvalidations.size >= CACHE_DEFAULTS.MAX_PENDING_INVALIDATIONS) {
      const oldestKey = this.pendingInvalidations.keys().next().value;
      if (oldestKey) {
        this.pendingInvalidations.delete(oldestKey);
      }
    }
    this.pendingInvalidations.set(namespaceKey, {
      namespaceKey,
      namespaceTtlSeconds,
      queuedAt: existing?.queuedAt ?? new Date().toISOString(),
      attempts: (existing?.attempts ?? 0) + 1,
      lastError,
    });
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
      this.metrics.payloadSkips += 1;
      return;
    }

    if (beforeWrite && !(await beforeWrite())) {
      this.metrics.staleFillDiscards += 1;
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
      this.metrics.lockAcquisitions += 1;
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
      this.metrics.lockContention += 1;
      const deadline = Date.now() + lockWaitMs;
      while (Date.now() < deadline) {
        await delay(CACHE_DEFAULTS.LOCK_POLL_INTERVAL_MS);
        const pollResult = await this.runRedisCommand("poll_get", (client) =>
          client.get(options.key),
        );
        if (pollResult.ok && pollResult.value !== null) {
          const parsed = safeJsonParse(pollResult.value, options.dateFields, options.validate);
          if (parsed.ok) {
            this.metrics.coalescedRequests += 1;
            return parsed.value;
          }
        }
      }
      this.metrics.lockTimeouts += 1;
    } else if (!lockAttempt.ok) {
      this.metrics.fallbacks += 1;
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

    if (!client?.isReady || this.evaluateCircuitState() === "OPEN") {
      this.metrics.bypasses += 1;
      this.metrics.fallbacks += 1;
      return options.loader();
    }

    const readResult = await this.runRedisCommand("get", (redis) => redis.get(options.key));
    if (!readResult.ok) {
      this.metrics.fallbacks += 1;
      return options.loader();
    }

    if (readResult.value !== null) {
      const parsed = safeJsonParse(readResult.value, options.dateFields, options.validate);
      if (parsed.ok) {
        this.metrics.hits += 1;
        return parsed.value;
      }
      this.metrics.errors += 1;
      await this.runRedisCommand("del_corrupt", (redis) => redis.del(options.key));
    }

    this.metrics.misses += 1;

    const existingInFlight = this.inFlight.get(options.key) as Promise<T> | undefined;
    if (existingInFlight) {
      this.metrics.coalescedRequests += 1;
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
    const namespaceTtlSeconds =
      options.namespaceTtlSeconds ?? CACHE_TTLS.NAMESPACE_METADATA_SECONDS;

    if (!config.enabled) {
      return options.loader();
    }

    if (!client?.isReady || this.evaluateCircuitState() === "OPEN") {
      this.metrics.bypasses += 1;
      this.metrics.fallbacks += 1;
      return options.loader();
    }

    // Reconcile pending invalidation for this namespace before trusting Redis reads.
    const pending = this.pendingInvalidations.get(options.namespaceKey);
    if (pending) {
      this.metrics.pendingInvalidationRetries += 1;
      const reconciled = await this.namespaces.rotateGeneration(
        options.namespaceKey,
        pending.namespaceTtlSeconds,
      );
      if (!reconciled.ok) {
        this.metrics.bypasses += 1;
        this.metrics.fallbacks += 1;
        return options.loader();
      }
      this.pendingInvalidations.delete(options.namespaceKey);
      this.metrics.invalidationSuccesses += 1;
    }

    const generation = await this.namespaces.resolveOrInitializeGeneration(
      options.namespaceKey,
      namespaceTtlSeconds,
    );
    if (!generation) {
      this.metrics.bypasses += 1;
      this.metrics.fallbacks += 1;
      return options.loader();
    }

    const key = options.buildKey(generation);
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
        if (this.pendingInvalidations.has(options.namespaceKey)) {
          return false;
        }
        const current = await this.namespaces.readGeneration(options.namespaceKey);
        return current.ok && current.generation === generation;
      },
    );
  }

  async invalidateNamespaces(
    namespaceKeys: readonly string[],
    namespaceTtlSeconds: number = CACHE_TTLS.NAMESPACE_METADATA_SECONDS,
  ): Promise<void> {
    const config = this.getConfig();
    if (!config.enabled || namespaceKeys.length === 0) {
      return;
    }

    const uniqueKeys = Array.from(new Set(namespaceKeys));
    await Promise.all(
      uniqueKeys.map(async (namespaceKey) => {
        this.metrics.invalidationAttempts += 1;
        let rotated = await this.namespaces.rotateGeneration(namespaceKey, namespaceTtlSeconds);

        if (!rotated.ok && this.evaluateCircuitState() !== "OPEN") {
          for (let retry = 0; retry < CACHE_DEFAULTS.INVALIDATION_RETRY_ATTEMPTS; retry += 1) {
            await delay(CACHE_DEFAULTS.INVALIDATION_RETRY_DELAY_MS);
            rotated = await this.namespaces.rotateGeneration(namespaceKey, namespaceTtlSeconds);
            if (rotated.ok) {
              break;
            }
          }
        }

        if (rotated.ok) {
          this.pendingInvalidations.delete(namespaceKey);
          this.metrics.invalidationSuccesses += 1;
          return;
        }

        this.metrics.invalidationFailures += 1;
        const reason = this.metrics.lastErrorMessage ?? "Redis invalidation failed";
        this.queuePendingInvalidation(namespaceKey, namespaceTtlSeconds, reason);
        console.warn("CACHE_INVALIDATION_QUEUED", {
          timestamp: new Date().toISOString(),
          namespaceKey,
          reason,
        });
      }),
    );
  }

  async reconcilePendingInvalidations(): Promise<number> {
    const config = this.getConfig();
    const client = this.getClient();
    if (
      !config.enabled ||
      !client?.isReady ||
      this.reconciling ||
      this.pendingInvalidations.size === 0
    ) {
      return 0;
    }

    this.reconciling = true;
    let recoveredCount = 0;
    try {
      const entries = Array.from(this.pendingInvalidations.values());
      for (const entry of entries) {
        this.metrics.pendingInvalidationRetries += 1;
        const rotated = await this.namespaces.rotateGeneration(
          entry.namespaceKey,
          entry.namespaceTtlSeconds,
        );
        if (rotated.ok) {
          this.pendingInvalidations.delete(entry.namespaceKey);
          this.metrics.invalidationSuccesses += 1;
          recoveredCount += 1;
        }
      }
      return recoveredCount;
    } finally {
      this.reconciling = false;
    }
  }

  async onRedisRecovered(): Promise<void> {
    this.recordCircuitSuccess();
    await this.reconcilePendingInvalidations();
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
      this.metrics.invalidationFailures += 1;
    }
  }

  getMetricsSnapshot(): CacheMetricsSnapshot {
    const config = this.getConfig();
    const client = this.getClient();
    return this.metrics.snapshot({
      enabled: config.enabled,
      connected: Boolean(client?.isReady),
      pendingInvalidations: this.pendingInvalidations.size,
      circuitState: this.evaluateCircuitState(),
      consecutiveFailures: this.consecutiveFailures,
      openUntilMs: this.openUntilMs,
    });
  }

  resetMetrics(): void {
    this.metrics.reset();
    this.pendingInvalidations.clear();
    this.recordCircuitSuccess();
  }
}

export function createCacheService(deps: CacheServiceDependencies): CacheService {
  return new CacheService(deps);
}

export const cacheService = new CacheService({
  getClient: () => getRedisClient(),
  getConfig: () => loadRedisConfig(),
});

registerRedisReadyListener(() => {
  void cacheService.onRedisRecovered();
});
