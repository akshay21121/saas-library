import { ERROR_CODES, type ErrorCode } from '@librarypilot/shared';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: unknown;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class ReadOnlyAccessError extends AppError {
  constructor(message = 'Mutations are disabled during read-only library inspection.') {
    super(403, ERROR_CODES.READ_ONLY_ACCESS_DENIED, message);
    this.name = 'ReadOnlyAccessError';
  }
}
