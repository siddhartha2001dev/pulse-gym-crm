export interface CacheSetOptions {
  EX?: number;
  PX?: number;
  NX?: boolean;
}

export interface RedisCommandClient {
  readonly isReady: boolean;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options?: CacheSetOptions): Promise<string | null>;
  del(keys: string | string[]): Promise<number>;
  incr(key: string): Promise<number>;
  ping(): Promise<string>;
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>;
  info?(section?: string): Promise<string>;
}

export type CircuitBreakerState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CacheMetricsSnapshot {
  enabled: boolean;
  connected: boolean;
  hits: number;
  misses: number;
  bypasses: number;
  hitRatio: number;
  errors: number;
  fallbacks: number;
  staleFillDiscards: number;
  namespaceInitFailures: number;
  namespaceRotations: number;
  invalidationAttempts: number;
  invalidationSuccesses: number;
  invalidationFailures: number;
  pendingInvalidations: number;
  pendingInvalidationRetries: number;
  lockAcquisitions: number;
  lockTimeouts: number;
  lockContention: number;
  coalescedRequests: number;
  payloadSkips: number;
  circuitBreaker: {
    state: CircuitBreakerState;
    consecutiveFailures: number;
    openUntil: string | null;
  };
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  commandLatencyMs: {
    samples: number;
    avg: number;
    max: number;
    p95: number;
  };
}

export interface CacheLoadOptions<T> {
  key: string;
  ttlSeconds: number;
  jitterRatio?: number;
  lockTtlMs?: number;
  lockWaitMs?: number;
  maxPayloadBytes?: number;
  dateFields?: ReadonlySet<string>;
  validate?: (value: unknown) => value is T;
  loader: () => Promise<T>;
}

export interface CacheNamespaceLoadOptions<T> {
  namespaceKey: string;
  buildKey: (generation: string) => string;
  ttlSeconds: number;
  namespaceTtlSeconds?: number;
  jitterRatio?: number;
  lockTtlMs?: number;
  lockWaitMs?: number;
  maxPayloadBytes?: number;
  dateFields?: ReadonlySet<string>;
  validate?: (value: unknown) => value is T;
  loader: () => Promise<T>;
}
