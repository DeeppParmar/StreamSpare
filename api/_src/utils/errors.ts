export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const Errors = {
  badRequest: (message: string, details?: Record<string, unknown>) =>
    new AppError(400, 'VALIDATION_ERROR', message, details),
  unauthorized: (message = 'Authentication required') =>
    new AppError(401, 'UNAUTHORIZED', message),
  forbidden: (message = 'You do not have permission for this action', code = 'FORBIDDEN') =>
    new AppError(403, code, message),
  notFound: (message = 'Record not found') =>
    new AppError(404, 'NOT_FOUND', message),
  conflict: (message: string, details?: Record<string, unknown>) =>
    new AppError(409, 'CONFLICT', message, details),
  unprocessable: (code: string, message: string, details?: Record<string, unknown>) =>
    new AppError(422, code, message, details),
  tooMany: (message = 'Too many requests; please wait a moment') =>
    new AppError(429, 'RATE_LIMITED', message),
};
