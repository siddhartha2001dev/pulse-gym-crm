import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

declare module "express-serve-static-core" {
  interface Request {
    requestId?: string;
  }
}

const REQUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

/**
 * Attaches a validated or freshly generated correlation ID to each request and response.
 */
export function requestContextMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const incoming = request.header("x-request-id")?.trim();
  const requestId = incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
  request.requestId = requestId;
  response.setHeader("X-Request-Id", requestId);
  next();
}

export function extractRequestAuditContext(request: Request) {
  const rawAgent = request.header("user-agent")?.trim();
  return {
    requestId: request.requestId,
    ipAddress: request.ip || request.socket.remoteAddress || undefined,
    userAgent: rawAgent ? rawAgent.slice(0, 255) : undefined,
  };
}
