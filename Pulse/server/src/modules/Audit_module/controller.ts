import type { NextFunction, Request, Response } from "express";
import { getRequiredDatabase } from "../../middlewares/databaseContext.js";
import { getValidatedParams, getValidatedQuery } from "../../middlewares/validateRequest.js";
import * as auditService from "./service.js";
import type { AuditLogFilters, AuditLogParams } from "./types.js";

/**
 * Lists paginated platform-scoped audit logs with validated search and filtering.
 */
export const getPlatformAuditLogs = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated query filters and database context
    const filters = getValidatedQuery<AuditLogFilters>(req);
    const database = getRequiredDatabase(req);

    // 2. Fetch authorized platform audit records
    const result = await auditService.getPlatformAuditLogs(database, filters);

    // 3. Return paginated response
    res.status(200).json({
      success: true,
      message: "Audit logs retrieved successfully",
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Returns available filter options for the Master Admin Audit Logs view.
 */
export const getPlatformAuditFilterOptions = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Obtain database context
    const database = getRequiredDatabase(req);

    // 2. Fetch filter options
    const options = await auditService.getPlatformAuditFilterOptions(database);

    // 3. Return success response
    res.status(200).json({
      success: true,
      message: "Audit filter options retrieved successfully",
      data: options,
    });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};

/**
 * Returns full safe details for a single platform-scoped audit log record.
 */
export const getPlatformAuditLogById = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // 1. Extract validated route parameters and database context
    const { auditLogId } = getValidatedParams<AuditLogParams>(req);
    const database = getRequiredDatabase(req);

    // 2. Fetch authorized platform audit detail
    const detail = await auditService.getPlatformAuditLogById(database, auditLogId);

    // 3. Return success response
    res.status(200).json({
      success: true,
      message: "Audit log retrieved successfully",
      data: detail,
    });
  } catch (error) {
    // 4. Forward error to centralized middleware
    next(error);
  }
};
