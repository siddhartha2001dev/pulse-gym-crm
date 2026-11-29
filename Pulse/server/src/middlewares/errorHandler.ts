import type { NextFunction, Request, Response } from "express";
import { Prisma } from "../generated/prisma/client.js";
import { AppError } from "../errors/AppError.js";

const RETRYABLE_PRISMA_CODES = new Set(["P2024", "P2028", "P2034"]);

/**
 * Handles unmatched API routes with a consistent 404 JSON error envelope.
 */
export function notFoundHandler(_request: Request, response: Response): void {
  response.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: "The requested resource was not found.",
    },
  });
}

/**
 * Centralized Express error middleware. Translates known application, JSON syntax,
 * and Prisma errors into safe HTTP responses while logging non-sensitive diagnostics.
 */
export function errorHandler(
  error: unknown,
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  void next;

  if (response.headersSent) {
    return;
  }

  if (error instanceof AppError) {
    if (error.statusCode >= 500) {
      console.error("API request failed", {
        method: request.method,
        route: request.route?.path,
        error: error.code,
      });
    }
    response.status(error.statusCode).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
    });
    return;
  }

  const prismaCode = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined;

  console.error("API request failed", {
    method: request.method,
    route: request.route?.path,
    error: prismaCode ?? (error instanceof Error ? error.name : "UnknownError"),
  });

  if (prismaCode && RETRYABLE_PRISMA_CODES.has(prismaCode)) {
    response.status(503).json({
      error: {
        code: "DATABASE_RETRY",
        message: "The database took too long to complete the request. Please try again.",
      },
    });
    return;
  }

  if (prismaCode === "P2002") {
    response.status(409).json({
      error: {
        code: "CONFLICT",
        message: "A conflicting record already exists.",
      },
    });
    return;
  }

  if (prismaCode === "P2025") {
    response.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "The requested resource was not found.",
      },
    });
    return;
  }

  if (prismaCode === "P2003") {
    response.status(400).json({
      error: {
        code: "INVALID_REFERENCE",
        message: "A referenced record does not exist.",
      },
    });
    return;
  }

  if (error instanceof SyntaxError && "status" in error && error.status === 400) {
    response.status(400).json({
      error: {
        code: "INVALID_INPUT",
        message: "The request body is invalid.",
      },
    });
    return;
  }

  response.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred.",
    },
  });
}
