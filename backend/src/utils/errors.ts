export interface ValidationIssueDetail {
  path: string;
  message: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;
  public readonly details?: ValidationIssueDetail[];

  constructor(
    message: string,
    statusCode: number,
    code: string,
    isOperational = true,
    details?: ValidationIssueDetail[]
  ) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = isOperational;
    this.details = details;
    Error.captureStackTrace?.(this, new.target);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: ValidationIssueDetail[]) {
    super(message, 400, "VALIDATION_ERROR", true, details);
  }
}

export class UnsupportedProviderError extends AppError {
  constructor(provider: string) {
    super(
      `Unsupported or unavailable provider: '${provider}'.`,
      400,
      "UNSUPPORTED_PROVIDER"
    );
  }
}

export class UnsupportedModelError extends AppError {
  constructor(provider: string, model: string) {
    super(
      `Unsupported or non-operational model '${model}' for provider '${provider}'.`,
      400,
      "UNSUPPORTED_MODEL"
    );
  }
}

export class NoEligibleModelError extends AppError {
  constructor(message = "No eligible provider or model satisfies the routing constraints.") {
    super(message, 422, "NO_ELIGIBLE_MODEL");
  }
}

export class ProviderConfigurationError extends AppError {
  constructor(message: string) {
    super(message, 500, "PROVIDER_CONFIGURATION_ERROR");
  }
}

export class ProviderAuthenticationError extends AppError {
  constructor(provider: string) {
    super(
      `Authentication failed with provider '${provider}'.`,
      502,
      "PROVIDER_AUTH_ERROR"
    );
  }
}

export class ProviderRateLimitError extends AppError {
  public readonly retryAfterMs?: number;

  constructor(provider: string, retryAfterMs?: number) {
    super(
      `Rate limit exceeded for provider '${provider}'. Please retry later.`,
      429,
      "PROVIDER_RATE_LIMIT"
    );
    this.retryAfterMs = retryAfterMs;
  }
}

export class ClientRateLimitError extends AppError {
  constructor(message = "Too many requests. Rate limit exceeded.") {
    super(message, 429, "RATE_LIMIT_EXCEEDED");
  }
}

export class ProviderQuotaExceededError extends AppError {
  constructor(provider: string) {
    super(
      `Provider '${provider}' quota or credit balance is exhausted.`,
      402,
      "PROVIDER_QUOTA_EXCEEDED"
    );
  }
}

export class ProviderTimeoutError extends AppError {
  constructor(provider: string) {
    super(
      `Request to provider '${provider}' timed out.`,
      504,
      "PROVIDER_TIMEOUT"
    );
  }
}

export class ExecutionDeadlineExceededError extends AppError {
  constructor(
    message = "Request execution exceeded the configured deadline."
  ) {
    super(message, 504, "EXECUTION_DEADLINE_EXCEEDED");
  }
}

export class ProviderBadRequestError extends AppError {
  constructor(provider: string, message?: string) {
    super(
      message || `Provider '${provider}' rejected the request.`,
      400,
      "PROVIDER_BAD_REQUEST"
    );
  }
}

export class ProviderModelUnavailableError extends AppError {
  public readonly providerId: string;
  public readonly modelId?: string;

  constructor(provider: string, model?: string, message?: string) {
    super(
      message ||
        `Requested model${model ? ` '${model}'` : ""} was not found or is not accessible on '${provider}'.`,
      400,
      "PROVIDER_MODEL_UNAVAILABLE"
    );
    this.providerId = provider;
    this.modelId = model;
  }
}

export class ProviderServiceError extends AppError {
  constructor(provider: string) {
    super(
      `Provider '${provider}' encountered an upstream service error.`,
      502,
      "PROVIDER_SERVICE_ERROR"
    );
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found.") {
    super(message, 404, "NOT_FOUND");
  }
}

export class ConflictError extends AppError {
  constructor(message = "Resource already exists.") {
    super(message, 409, "CONFLICT");
  }
}

export class DatabaseUnavailableError extends AppError {
  constructor(message = "Database persistence is currently unavailable.") {
    super(message, 503, "DATABASE_UNAVAILABLE");
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required.") {
    super(message, 401, "UNAUTHORIZED");
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Insufficient permissions.") {
    super(message, 403, "FORBIDDEN");
  }
}

export class InsufficientCreditsError extends AppError {
  constructor(
    message = "Your wallet balance is insufficient for this request."
  ) {
    super(message, 402, "INSUFFICIENT_CREDITS");
  }
}

export class SpendingLimitExceededError extends AppError {
  constructor(message = "Tenant spending limit has been reached.") {
    super(message, 402, "SPENDING_LIMIT_EXCEEDED");
  }
}
