import type { NextFunction, Request, Response } from "express";
import { AppError } from "../errors/AppError.js";
import { logSecurityEvent } from "../common/security/securityLogger.js";

export type RateLimiterOptions = {
  name: string;
  windowMs: number;
  maxRequests: number;
};

type WindowEntry = {
  count: number;
  resetAt: number;
};

function parsePositiveInteger(rawValue: string | undefined, fallback: number): number {
  if (!rawValue) return fallback;
  const parsed = Number.parseInt(rawValue, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Parses TRUST_PROXY environment configuration safely.
 * Defaults to `false` so arbitrary forwarded headers are never trusted without explicit setup.
 */
export function parseTrustProxySetting(rawValue: string | undefined): boolean | number | string {
  const value = rawValue?.trim();
  if (!value || value === "false") return false;
  if (value === "true") return true;
  if (/^\d+$/.test(value)) return Number.parseInt(value, 10);
  return value;
}

/**
 * In-memory fixed-window rate limiter keyed by scope + Express-resolved client IP.
 * For multi-instance production deployments, replace the backing store with a shared store (e.g. Redis).
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const entries = new Map<string, WindowEntry>();
  let requestsSincePrune = 0;

  return (request: Request, response: Response, next: NextFunction): void => {
    if (process.env.RATE_LIMIT_ENABLED === "false") {
      next();
      return;
    }

    const now = Date.now();
    requestsSincePrune += 1;
    if (requestsSincePrune >= 200) {
      requestsSincePrune = 0;
      for (const [key, entry] of entries) {
        if (entry.resetAt <= now) {
          entries.delete(key);
        }
      }
    }

    const clientIp = request.ip || request.socket.remoteAddress || "unknown";
    const key = `${options.name}:${clientIp}`;
    const existing = entries.get(key);
    const active: WindowEntry =
      !existing || existing.resetAt <= now
        ? { count: 0, resetAt: now + options.windowMs }
        : existing;

    active.count += 1;
    entries.set(key, active);

    const remaining = Math.max(0, options.maxRequests - active.count);
    const resetSeconds = Math.max(1, Math.ceil((active.resetAt - now) / 1000));

    response.setHeader("RateLimit-Limit", String(options.maxRequests));
    response.setHeader("RateLimit-Remaining", String(remaining));
    response.setHeader("RateLimit-Reset", String(resetSeconds));

    if (active.count > options.maxRequests) {
      response.setHeader("Retry-After", String(resetSeconds));
      logSecurityEvent("RATE_LIMIT_EXCEEDED", {
        route: request.originalUrl,
        method: request.method,
        ip: clientIp,
        code: "RATE_LIMIT_EXCEEDED",
      });
      next(new AppError("Too many requests. Please try again later.", 429, "RATE_LIMIT_EXCEEDED"));
      return;
    }

    next();
  };
}

export function createAuthRateLimiters() {
  const windowMs = parsePositiveInteger(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000);
  const authMax = parsePositiveInteger(process.env.AUTH_RATE_LIMIT_MAX, 30);
  const refreshMax = parsePositiveInteger(process.env.REFRESH_RATE_LIMIT_MAX, 120);

  return {
    loginLimiter: createRateLimiter({ name: "auth-login", windowMs, maxRequests: authMax }),
    registerLimiter: createRateLimiter({ name: "auth-register", windowMs, maxRequests: authMax }),
    refreshLimiter: createRateLimiter({
      name: "auth-refresh",
      windowMs,
      maxRequests: refreshMax,
    }),
    invitationLimiter: createRateLimiter({
      name: "invitation-accept",
      windowMs,
      maxRequests: authMax,
    }),
  };
}
