import { describe, expect, it } from "vitest";
import type { RetryPolicyConfig } from "../src/modules/execution/execution.types.js";
import { evaluateRetry } from "../src/modules/execution/retry.policy.js";

const basePolicy: RetryPolicyConfig = {
  maxAttemptsPerProvider: 3,
  maxFallbackProviders: 2,
  initialRetryDelayMs: 300,
  backoffMultiplier: 2,
  maxRetryDelayMs: 3000,
  jitterEnabled: false,
  maxExecutionDeadlineMs: 15000,
  maxRetryAfterMs: 5000,
};

describe("RetryPolicy", () => {
  it("computes exponential backoff without jitter when jitterEnabled is false", () => {
    const attempt1 = evaluateRetry({
      attempt: 1,
      retryable: true,
      policy: basePolicy,
      remainingDeadlineMs: 10000,
    });
    const attempt2 = evaluateRetry({
      attempt: 2,
      retryable: true,
      policy: basePolicy,
      remainingDeadlineMs: 10000,
    });

    expect(attempt1).toEqual({ shouldRetry: true, delayMs: 300 });
    expect(attempt2).toEqual({ shouldRetry: true, delayMs: 600 });
  });

  it("applies bounded jitter when jitterEnabled is true", () => {
    const policy: RetryPolicyConfig = { ...basePolicy, jitterEnabled: true };

    const low = evaluateRetry({
      attempt: 1,
      retryable: true,
      policy,
      remainingDeadlineMs: 10000,
      randomFn: () => 0,
    });
    const high = evaluateRetry({
      attempt: 1,
      retryable: true,
      policy,
      remainingDeadlineMs: 10000,
      randomFn: () => 1,
    });

    expect(low.delayMs).toBe(150);
    expect(high.delayMs).toBe(300);
  });

  it("enforces maxRetryDelayMs", () => {
    const policy: RetryPolicyConfig = {
      ...basePolicy,
      maxAttemptsPerProvider: 10,
      initialRetryDelayMs: 1000,
      backoffMultiplier: 3,
      maxRetryDelayMs: 3000,
    };

    const decision = evaluateRetry({
      attempt: 4,
      retryable: true,
      policy,
      remainingDeadlineMs: 10000,
    });

    expect(decision.shouldRetry).toBe(true);
    expect(decision.delayMs).toBe(3000);
  });

  it("respects Retry-After and clamps it with maxRetryAfterMs", () => {
    const withinBound = evaluateRetry({
      attempt: 1,
      retryable: true,
      policy: basePolicy,
      remainingDeadlineMs: 10000,
      retryAfterMs: 1200,
    });
    expect(withinBound).toEqual({ shouldRetry: true, delayMs: 1200 });

    const clamped = evaluateRetry({
      attempt: 1,
      retryable: true,
      policy: basePolicy,
      remainingDeadlineMs: 10000,
      retryAfterMs: 60000,
    });
    expect(clamped).toEqual({ shouldRetry: true, delayMs: 5000 });
  });

  it("prevents retry when maxAttemptsPerProvider is reached or insufficient deadline remains", () => {
    const maxReached = evaluateRetry({
      attempt: 3,
      retryable: true,
      policy: basePolicy,
      remainingDeadlineMs: 10000,
    });
    expect(maxReached.shouldRetry).toBe(false);
    expect(maxReached.reason).toBe("max_attempts_reached");

    const noTime = evaluateRetry({
      attempt: 1,
      retryable: true,
      policy: basePolicy,
      remainingDeadlineMs: 250,
    });
    expect(noTime.shouldRetry).toBe(false);
    expect(noTime.reason).toBe("insufficient_deadline_remaining");
  });
});
