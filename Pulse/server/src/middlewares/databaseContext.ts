import type { NextFunction, Request, Response } from "express";
import type { PrismaClient } from "../generated/prisma/client.js";
import { AppError } from "../errors/AppError.js";

declare module "express-serve-static-core" {
  interface Request {
    db?: PrismaClient | null;
  }
}

/**
 * Attaches the injected Prisma client (or null when unconfigured) to each request.
 */
export function attachDatabase(database: PrismaClient | null) {
  return (request: Request, _response: Response, next: NextFunction): void => {
    request.db = database;
    next();
  };
}

/**
 * Rejects requests with 503 DATABASE_UNAVAILABLE when no database client is configured.
 */
export function requireDatabase(
  unavailableMessage = "The service is unavailable until the database is configured.",
) {
  return (request: Request, _response: Response, next: NextFunction): void => {
    if (!request.db) {
      next(new AppError(unavailableMessage, 503, "DATABASE_UNAVAILABLE"));
      return;
    }
    next();
  };
}

/**
 * Returns the active Prisma client from the request or throws 503 DATABASE_UNAVAILABLE.
 */
export function getRequiredDatabase(request: Request): PrismaClient {
  if (!request.db) {
    throw new AppError(
      "The service is unavailable until the database is configured.",
      503,
      "DATABASE_UNAVAILABLE",
    );
  }
  return request.db;
}
