import type { NextFunction, Request, Response } from "express";
import { AppError } from "../errors/AppError.js";
import { logSecurityEvent } from "../common/security/securityLogger.js";

/**
 * Resolves the configured allow-list of browser origins from CLIENT_ORIGIN.
 */
export function allowedOrigins(): string[] {
  const raw = process.env.CLIENT_ORIGIN ?? "http://localhost:5173";
  return raw
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);
}

/**
 * Verifies that cookie-authenticated state-changing requests with a browser Origin header
 * come only from configured allowed origins (CSRF defense-in-depth).
 */
export function requireTrustedOrigin(
  request: Request,
  _response: Response,
  next: NextFunction,
): void {
  const originHeader = request.header("origin");
  if (!originHeader) {
    next();
    return;
  }

  const normalizedOrigin = originHeader.trim().replace(/\/$/, "");
  if (!allowedOrigins().includes(normalizedOrigin)) {
    logSecurityEvent("AUTHORIZATION_DENIED", {
      code: "ACCESS_DENIED",
      route: request.originalUrl,
      method: request.method,
      ip: request.ip,
      outcome: "untrusted_origin",
    });
    next(new AppError("Cross-origin cookie request is not allowed.", 403, "ACCESS_DENIED"));
    return;
  }

  next();
}
