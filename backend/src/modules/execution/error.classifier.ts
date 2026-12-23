import {
  AppError,
  ExecutionDeadlineExceededError,
  NoEligibleModelError,
  ProviderAuthenticationError,
  ProviderBadRequestError,
  ProviderConfigurationError,
  ProviderModelUnavailableError,
  ProviderQuotaExceededError,
  ProviderRateLimitError,
  ProviderServiceError,
  ProviderTimeoutError,
  UnsupportedModelError,
  UnsupportedProviderError,
  ValidationError,
} from "../../utils/errors.js";
import type { ClassifiedError } from "./execution.types.js";

interface HttpLikeError {
  status?: number;
  statusCode?: number;
  code?: string;
  name?: string;
  message?: string;
}

const RETRYABLE_NETWORK_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
]);

function asHttpLikeError(error: unknown): HttpLikeError | undefined {
  if (typeof error === "object" && error !== null) {
    return error as HttpLikeError;
  }
  return undefined;
}

/**
 * Classifies provider and execution errors into retryable vs. non-retryable
 * and determines whether the failure counts toward circuit-breaker opening.
 */
export function classifyError(
  error: unknown,
  providerId = "unknown"
): ClassifiedError {
  if (error instanceof ExecutionDeadlineExceededError) {
    return {
      retryable: false,
      fallbackEligible: false,
      countsTowardCircuitBreaker: false,
      category: "deadline_exceeded",
      appError: error,
    };
  }

  if (error instanceof ValidationError) {
    return {
      retryable: false,
      fallbackEligible: false,
      countsTowardCircuitBreaker: false,
      category: "validation",
      appError: error,
    };
  }

  if (error instanceof UnsupportedProviderError) {
    return {
      retryable: false,
      fallbackEligible: false,
      countsTowardCircuitBreaker: false,
      category: "unsupported_provider",
      appError: error,
    };
  }

  if (
    error instanceof UnsupportedModelError ||
    error instanceof NoEligibleModelError
  ) {
    return {
      retryable: false,
      fallbackEligible: false,
      countsTowardCircuitBreaker: false,
      category: "unsupported_model",
      appError: error,
    };
  }

  if (error instanceof ProviderConfigurationError) {
    return {
      retryable: false,
      fallbackEligible: false,
      countsTowardCircuitBreaker: false,
      category: "configuration",
      appError: error,
    };
  }

  if (error instanceof ProviderAuthenticationError) {
    return {
      retryable: false,
      fallbackEligible: false,
      countsTowardCircuitBreaker: false,
      category: "auth",
      appError: error,
    };
  }

  if (error instanceof ProviderModelUnavailableError) {
    return {
      retryable: false,
      fallbackEligible: true,
      countsTowardCircuitBreaker: false,
      category: "model_unavailable",
      appError: error,
    };
  }

  if (error instanceof ProviderBadRequestError) {
    return {
      retryable: false,
      fallbackEligible: false,
      countsTowardCircuitBreaker: false,
      category: "invalid_request",
      appError: error,
    };
  }

  if (error instanceof ProviderQuotaExceededError) {
    return {
      retryable: false,
      fallbackEligible: true,
      countsTowardCircuitBreaker: false,
      category: "quota_exceeded",
      appError: error,
    };
  }

  if (error instanceof ProviderRateLimitError) {
    return {
      retryable: true,
      fallbackEligible: true,
      countsTowardCircuitBreaker: true,
      category: "rate_limit",
      retryAfterMs: error.retryAfterMs,
      appError: error,
    };
  }

  if (error instanceof ProviderTimeoutError) {
    return {
      retryable: true,
      fallbackEligible: true,
      countsTowardCircuitBreaker: true,
      category: "timeout",
      appError: error,
    };
  }

  if (error instanceof ProviderServiceError) {
    return {
      retryable: true,
      fallbackEligible: true,
      countsTowardCircuitBreaker: true,
      category: "upstream_5xx",
      appError: error,
    };
  }

  if (error instanceof AppError) {
    const retryable = error.statusCode >= 500 || error.statusCode === 429;
    return {
      retryable,
      fallbackEligible: retryable,
      countsTowardCircuitBreaker: retryable,
      category: retryable ? "upstream_5xx" : "invalid_request",
      appError: error,
    };
  }

  const errObj = asHttpLikeError(error);
  const status = errObj?.status ?? errObj?.statusCode;

  if (status === 429) {
    return {
      retryable: true,
      fallbackEligible: true,
      countsTowardCircuitBreaker: true,
      category: "rate_limit",
      appError: new ProviderRateLimitError(providerId),
    };
  }

  if (status === 401 || status === 403) {
    return {
      retryable: false,
      fallbackEligible: false,
      countsTowardCircuitBreaker: false,
      category: "auth",
      appError: new ProviderAuthenticationError(providerId),
    };
  }

  if (status === 404) {
    return {
      retryable: false,
      fallbackEligible: true,
      countsTowardCircuitBreaker: false,
      category: "model_unavailable",
      appError: new ProviderModelUnavailableError(providerId),
    };
  }

  if (status === 400 || status === 422) {
    return {
      retryable: false,
      fallbackEligible: false,
      countsTowardCircuitBreaker: false,
      category: "invalid_request",
      appError: new ProviderBadRequestError(providerId),
    };
  }

  if (status !== undefined && status >= 500) {
    return {
      retryable: true,
      fallbackEligible: true,
      countsTowardCircuitBreaker: true,
      category: "upstream_5xx",
      appError: new ProviderServiceError(providerId),
    };
  }

  if (errObj?.name === "AbortError") {
    return {
      retryable: true,
      fallbackEligible: true,
      countsTowardCircuitBreaker: true,
      category: "timeout",
      appError: new ProviderTimeoutError(providerId),
    };
  }

  if (errObj?.code && RETRYABLE_NETWORK_CODES.has(errObj.code)) {
    return {
      retryable: true,
      fallbackEligible: true,
      countsTowardCircuitBreaker: true,
      category: "connection",
      appError: new ProviderServiceError(providerId),
    };
  }

  return {
    retryable: true,
    fallbackEligible: true,
    countsTowardCircuitBreaker: true,
    category: "unknown",
    appError: new ProviderServiceError(providerId),
  };
}
