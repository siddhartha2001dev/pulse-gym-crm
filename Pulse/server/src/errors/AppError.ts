export type ErrorDetails = Record<string, unknown> | unknown[];

/**
 * Typed application error handled by the centralized Express error middleware.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ErrorDetails;

  constructor(message: string, statusCode = 500, code = "INTERNAL_ERROR", details?: ErrorDetails) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  /**
   * Backward-compatible status getter for consumers expecting `error.status`.
   */
  get status(): number {
    return this.statusCode;
  }
}
