import type { NextFunction, Request, Response } from "express";
import { AppError } from "../errors/AppError.js";

export type Parser<T> = (value: unknown) => T;

export interface RequestValidationSchemas<TParams = unknown, TQuery = unknown, TBody = unknown> {
  params?: Parser<TParams>;
  query?: Parser<TQuery>;
  body?: Parser<TBody>;
}

export interface ValidatedRequestData {
  params?: unknown;
  query?: unknown;
  body?: unknown;
}

declare module "express-serve-static-core" {
  interface Request {
    validated?: ValidatedRequestData;
  }
}

/**
 * Validates request params, query, and body using the provided schema parsers
 * and stores the sanitized results on `request.validated`.
 */
export function validateRequest<TParams = unknown, TQuery = unknown, TBody = unknown>(
  schemas: RequestValidationSchemas<TParams, TQuery, TBody>,
) {
  return (request: Request, _response: Response, next: NextFunction): void => {
    try {
      const validated: ValidatedRequestData = {};
      if (schemas.params) {
        validated.params = schemas.params(request.params);
      }
      if (schemas.query) {
        validated.query = schemas.query(request.query);
      }
      if (schemas.body) {
        validated.body = schemas.body(request.body);
      }
      request.validated = validated;
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Retrieves validated route parameters populated by `validateRequest`.
 */
export function getValidatedParams<T>(request: Request): T {
  if (!request.validated || request.validated.params === undefined) {
    throw new AppError("Validated request parameters are missing.", 500, "INTERNAL_ERROR");
  }
  return request.validated.params as T;
}

/**
 * Retrieves validated request body populated by `validateRequest`.
 */
export function getValidatedBody<T>(request: Request): T {
  if (!request.validated || request.validated.body === undefined) {
    throw new AppError("Validated request body is missing.", 500, "INTERNAL_ERROR");
  }
  return request.validated.body as T;
}

/**
 * Retrieves validated query parameters populated by `validateRequest`.
 */
export function getValidatedQuery<T>(request: Request): T {
  if (!request.validated || request.validated.query === undefined) {
    throw new AppError("Validated query parameters are missing.", 500, "INTERNAL_ERROR");
  }
  return request.validated.query as T;
}
