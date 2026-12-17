import { describe, expect, it } from "vitest";
import { classifyError } from "../src/modules/execution/error.classifier.js";
import {
  ProviderAuthenticationError,
  ProviderBadRequestError,
  ProviderConfigurationError,
  ProviderQuotaExceededError,
  ProviderRateLimitError,
  ProviderServiceError,
  ProviderTimeoutError,
  UnsupportedModelError,
  UnsupportedProviderError,
  ValidationError,
} from "../src/utils/errors.js";

describe("ErrorClassifier", () => {
  it("classifies transient errors as retryable and circuit-breaker eligible", () => {
    const timeout = classifyError(new ProviderTimeoutError("groq"), "groq");
    expect(timeout.retryable).toBe(true);
    expect(timeout.countsTowardCircuitBreaker).toBe(true);
    expect(timeout.category).toBe("timeout");

    const connErr = Object.assign(new Error("reset"), { code: "ECONNRESET" });
    const connection = classifyError(connErr, "groq");
    expect(connection.retryable).toBe(true);
    expect(connection.countsTowardCircuitBreaker).toBe(true);
    expect(connection.category).toBe("connection");

    const http500 = classifyError(
      Object.assign(new Error("server error"), { status: 500 }),
      "groq"
    );
    expect(http500.retryable).toBe(true);
    expect(http500.countsTowardCircuitBreaker).toBe(true);
    expect(http500.appError).toBeInstanceOf(ProviderServiceError);

    const rateLimit = classifyError(
      new ProviderRateLimitError("groq", 1500),
      "groq"
    );
    expect(rateLimit.retryable).toBe(true);
    expect(rateLimit.countsTowardCircuitBreaker).toBe(true);
    expect(rateLimit.retryAfterMs).toBe(1500);
    expect(rateLimit.category).toBe("rate_limit");
  });

  it("classifies permanent errors as non-retryable and excludes them from circuit-breaker counts", () => {
    const auth = classifyError(new ProviderAuthenticationError("groq"), "groq");
    expect(auth.retryable).toBe(false);
    expect(auth.countsTowardCircuitBreaker).toBe(false);

    const badReq = classifyError(new ProviderBadRequestError("groq"), "groq");
    expect(badReq.retryable).toBe(false);
    expect(badReq.countsTowardCircuitBreaker).toBe(false);

    const unsupportedProv = classifyError(
      new UnsupportedProviderError("openai"),
      "openai"
    );
    expect(unsupportedProv.retryable).toBe(false);
    expect(unsupportedProv.countsTowardCircuitBreaker).toBe(false);

    const unsupportedModel = classifyError(
      new UnsupportedModelError("groq", "bad-model"),
      "groq"
    );
    expect(unsupportedModel.retryable).toBe(false);
    expect(unsupportedModel.countsTowardCircuitBreaker).toBe(false);

    const configErr = classifyError(
      new ProviderConfigurationError("missing key"),
      "groq"
    );
    expect(configErr.retryable).toBe(false);
    expect(configErr.countsTowardCircuitBreaker).toBe(false);

    const validationErr = classifyError(
      new ValidationError("invalid payload"),
      "groq"
    );
    expect(validationErr.retryable).toBe(false);
    expect(validationErr.countsTowardCircuitBreaker).toBe(false);

    const quotaErr = classifyError(
      new ProviderQuotaExceededError("openai"),
      "openai"
    );
    expect(quotaErr.retryable).toBe(false);
    expect(quotaErr.countsTowardCircuitBreaker).toBe(false);
    expect(quotaErr.category).toBe("quota_exceeded");
  });
});
