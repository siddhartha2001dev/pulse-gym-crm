import { performance } from "node:perf_hooks";
import { getRedisClient, getRedisConfigSnapshot } from "./redis.client.js";

export interface RedisMemorySummary {
  usedMemoryBytes: number | null;
  usedMemoryHuman: string | null;
  maxMemoryBytes: number | null;
  maxMemoryPolicy: string | null;
}

export interface RedisHealthStatus {
  configured: boolean;
  enabled: boolean;
  connected: boolean;
  status: "up" | "down" | "disabled";
  latencyMs: number | null;
  memory?: RedisMemorySummary;
}

function parseInfoField(rawInfo: string, field: string): string | null {
  const line = rawInfo.split(/\r?\n/).find((entry) => entry.startsWith(`${field}:`));
  if (!line) {
    return null;
  }
  const value = line.slice(field.length + 1).trim();
  return value || null;
}

function parseOptionalInt(raw: string | null): number | null {
  if (!raw) {
    return null;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function parseMemorySummary(rawInfo: string): RedisMemorySummary {
  return {
    usedMemoryBytes: parseOptionalInt(parseInfoField(rawInfo, "used_memory")),
    usedMemoryHuman: parseInfoField(rawInfo, "used_memory_human"),
    maxMemoryBytes: parseOptionalInt(parseInfoField(rawInfo, "maxmemory")),
    maxMemoryPolicy: parseInfoField(rawInfo, "maxmemory_policy"),
  };
}

export async function getRedisHealth(includeMemory = false): Promise<RedisHealthStatus> {
  const config = getRedisConfigSnapshot();
  if (!config.url) {
    return {
      configured: false,
      enabled: false,
      connected: false,
      status: "disabled",
      latencyMs: null,
    };
  }

  if (!config.enabled) {
    return {
      configured: true,
      enabled: false,
      connected: false,
      status: "disabled",
      latencyMs: null,
    };
  }

  const client = getRedisClient();
  if (!client?.isReady) {
    return {
      configured: true,
      enabled: true,
      connected: false,
      status: "down",
      latencyMs: null,
    };
  }

  const start = performance.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      client.ping(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Redis ping timed out after ${config.commandTimeoutMs}ms`)),
          config.commandTimeoutMs,
        );
      }),
    ]);

    let memory: RedisMemorySummary | undefined;
    if (includeMemory) {
      try {
        const rawInfo = await Promise.race([
          client.info("memory"),
          new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error("Redis info timed out")), config.commandTimeoutMs);
          }),
        ]);
        memory = parseMemorySummary(rawInfo);
      } catch {
        // Memory stats are optional observability metadata.
      }
    }

    return {
      configured: true,
      enabled: true,
      connected: true,
      status: "up",
      latencyMs: Number((performance.now() - start).toFixed(2)),
      ...(memory ? { memory } : {}),
    };
  } catch {
    return {
      configured: true,
      enabled: true,
      connected: false,
      status: "down",
      latencyMs: Number((performance.now() - start).toFixed(2)),
    };
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
