import { CACHE_DEFAULTS } from "./cache.constants.js";
import type { CacheMetricsSnapshot, CircuitBreakerState } from "./cache.types.js";

export class CacheMetricsTracker {
  private readonly latencySamples: number[] = [];

  public hits = 0;
  public misses = 0;
  public bypasses = 0;
  public errors = 0;
  public fallbacks = 0;
  public staleFillDiscards = 0;
  public namespaceInitFailures = 0;
  public namespaceRotations = 0;
  public invalidationAttempts = 0;
  public invalidationSuccesses = 0;
  public invalidationFailures = 0;
  public pendingInvalidationRetries = 0;
  public lockAcquisitions = 0;
  public lockTimeouts = 0;
  public lockContention = 0;
  public coalescedRequests = 0;
  public payloadSkips = 0;
  public lastErrorAt: string | null = null;
  public lastErrorMessage: string | null = null;

  recordLatency(durationMs: number): void {
    this.latencySamples.push(durationMs);
    if (this.latencySamples.length > CACHE_DEFAULTS.LATENCY_SAMPLE_WINDOW) {
      this.latencySamples.shift();
    }
  }

  recordError(operation: string, message: string): void {
    this.errors += 1;
    this.lastErrorAt = new Date().toISOString();
    this.lastErrorMessage = `${operation}: ${message}`;
  }

  snapshot(context: {
    enabled: boolean;
    connected: boolean;
    pendingInvalidations: number;
    circuitState: CircuitBreakerState;
    consecutiveFailures: number;
    openUntilMs: number | null;
  }): CacheMetricsSnapshot {
    const totalReads = this.hits + this.misses;
    const sorted = [...this.latencySamples].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, val) => acc + val, 0);
    const p95Index = Math.max(0, Math.ceil(sorted.length * 0.95) - 1);

    return {
      enabled: context.enabled,
      connected: context.connected,
      hits: this.hits,
      misses: this.misses,
      bypasses: this.bypasses,
      hitRatio: totalReads > 0 ? Number((this.hits / totalReads).toFixed(4)) : 0,
      errors: this.errors,
      fallbacks: this.fallbacks,
      staleFillDiscards: this.staleFillDiscards,
      namespaceInitFailures: this.namespaceInitFailures,
      namespaceRotations: this.namespaceRotations,
      invalidationAttempts: this.invalidationAttempts,
      invalidationSuccesses: this.invalidationSuccesses,
      invalidationFailures: this.invalidationFailures,
      pendingInvalidations: context.pendingInvalidations,
      pendingInvalidationRetries: this.pendingInvalidationRetries,
      lockAcquisitions: this.lockAcquisitions,
      lockTimeouts: this.lockTimeouts,
      lockContention: this.lockContention,
      coalescedRequests: this.coalescedRequests,
      payloadSkips: this.payloadSkips,
      circuitBreaker: {
        state: context.circuitState,
        consecutiveFailures: context.consecutiveFailures,
        openUntil: context.openUntilMs ? new Date(context.openUntilMs).toISOString() : null,
      },
      lastErrorAt: this.lastErrorAt,
      lastErrorMessage: this.lastErrorMessage,
      commandLatencyMs: {
        samples: sorted.length,
        avg: sorted.length > 0 ? Number((sum / sorted.length).toFixed(2)) : 0,
        max: sorted.length > 0 ? Number((sorted[sorted.length - 1] ?? 0).toFixed(2)) : 0,
        p95: sorted.length > 0 ? Number((sorted[p95Index] ?? 0).toFixed(2)) : 0,
      },
    };
  }

  reset(): void {
    this.hits = 0;
    this.misses = 0;
    this.bypasses = 0;
    this.errors = 0;
    this.fallbacks = 0;
    this.staleFillDiscards = 0;
    this.namespaceInitFailures = 0;
    this.namespaceRotations = 0;
    this.invalidationAttempts = 0;
    this.invalidationSuccesses = 0;
    this.invalidationFailures = 0;
    this.pendingInvalidationRetries = 0;
    this.lockAcquisitions = 0;
    this.lockTimeouts = 0;
    this.lockContention = 0;
    this.coalescedRequests = 0;
    this.payloadSkips = 0;
    this.lastErrorAt = null;
    this.lastErrorMessage = null;
    this.latencySamples.length = 0;
  }
}
