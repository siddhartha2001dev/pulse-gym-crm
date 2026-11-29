import { performance } from "node:perf_hooks";
import { getRedisClient, getRedisConfigSnapshot } from "./redis.client.js";

export interface RedisHealthStatus {
  configured: boolean;
  enabled: boolean;
  connected: boolean;
  status: "up" | "down" | "disabled";
  latencyMs: number | null;
}

export async function getRedisHealth(): Promise<RedisHealthStatus> {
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

    return {
      configured: true,
      enabled: true,
      connected: true,
      status: "up",
      latencyMs: Number((performance.now() - start).toFixed(2)),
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
