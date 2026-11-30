import { randomUUID } from "node:crypto";
import { CACHE_DEFAULTS, CACHE_TTLS } from "./cache.constants.js";
import type { CacheMetricsTracker } from "./cache.metrics.js";
import type { RedisCommandClient } from "./cache.types.js";

export type CommandRunner = <T>(
  operation: string,
  fn: (client: RedisCommandClient) => Promise<T>,
) => Promise<{ ok: true; value: T } | { ok: false }>;

const VALID_GENERATION_RE = /^[a-zA-Z0-9_-]{8,128}$/;

function isValidGeneration(value: string | null | undefined): value is string {
  return typeof value === "string" && VALID_GENERATION_RE.test(value);
}

/**
 * Manages non-reusable UUID namespace generation tokens stored in Redis.
 * Ensures first invalidation always transitions to a distinct generation and
 * evicted namespace metadata never reactivates stale cached payloads.
 */
export class NamespaceGenerationManager {
  constructor(
    private readonly runCommand: CommandRunner,
    private readonly metrics: CacheMetricsTracker,
  ) {}

  async readGeneration(
    namespaceKey: string,
  ): Promise<{ ok: true; generation: string | null } | { ok: false }> {
    const readResult = await this.runCommand("get_namespace_generation", (client) =>
      client.get(namespaceKey),
    );
    if (!readResult.ok) {
      return { ok: false };
    }
    if (!readResult.value) {
      return { ok: true, generation: null };
    }
    if (!isValidGeneration(readResult.value)) {
      return { ok: true, generation: null };
    }
    return { ok: true, generation: readResult.value };
  }

  async resolveOrInitializeGeneration(
    namespaceKey: string,
    namespaceTtlSeconds: number = CACHE_TTLS.NAMESPACE_METADATA_SECONDS,
  ): Promise<string | null> {
    const existing = await this.readGeneration(namespaceKey);
    if (!existing.ok) {
      this.metrics.namespaceInitFailures += 1;
      return null;
    }
    if (existing.generation) {
      return existing.generation;
    }

    for (let attempt = 0; attempt < CACHE_DEFAULTS.NAMESPACE_INIT_MAX_ATTEMPTS; attempt += 1) {
      const candidate = randomUUID();
      const setAttempt = await this.runCommand("init_namespace_generation", (client) =>
        client.set(namespaceKey, candidate, { NX: true, EX: namespaceTtlSeconds }),
      );
      if (!setAttempt.ok) {
        this.metrics.namespaceInitFailures += 1;
        return null;
      }
      if (setAttempt.value === "OK") {
        this.metrics.namespaceRotations += 1;
        return candidate;
      }

      // Another caller won the NX race: read the authoritative generation it stored.
      const winner = await this.readGeneration(namespaceKey);
      if (!winner.ok) {
        this.metrics.namespaceInitFailures += 1;
        return null;
      }
      if (winner.generation) {
        return winner.generation;
      }
    }

    this.metrics.namespaceInitFailures += 1;
    return null;
  }

  async rotateGeneration(
    namespaceKey: string,
    namespaceTtlSeconds: number = CACHE_TTLS.NAMESPACE_METADATA_SECONDS,
  ): Promise<{ ok: true; generation: string } | { ok: false }> {
    const nextGeneration = randomUUID();
    const result = await this.runCommand("rotate_namespace_generation", (client) =>
      client.set(namespaceKey, nextGeneration, { EX: namespaceTtlSeconds }),
    );
    if (!result.ok || result.value !== "OK") {
      return { ok: false };
    }
    this.metrics.namespaceRotations += 1;
    return { ok: true, generation: nextGeneration };
  }
}
