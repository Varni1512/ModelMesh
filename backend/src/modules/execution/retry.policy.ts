import type { RetryPolicyConfig } from "./execution.types.js";
import type { RandomFn } from "./retry.utils.js";

export interface RetryDecision {
  shouldRetry: boolean;
  delayMs: number;
  reason?: string;
}

/**
 * Computes exponential backoff with optional bounded jitter, Retry-After support,
 * max delay clamping, and remaining deadline validation.
 */
export function evaluateRetry(params: {
  attempt: number;
  retryable: boolean;
  policy: RetryPolicyConfig;
  remainingDeadlineMs: number;
  retryAfterMs?: number;
  randomFn?: RandomFn;
}): RetryDecision {
  const {
    attempt,
    retryable,
    policy,
    remainingDeadlineMs,
    retryAfterMs,
    randomFn = Math.random,
  } = params;

  if (!retryable) {
    return { shouldRetry: false, delayMs: 0, reason: "non_retryable_error" };
  }

  if (attempt >= policy.maxAttemptsPerProvider) {
    return { shouldRetry: false, delayMs: 0, reason: "max_attempts_reached" };
  }

  if (remainingDeadlineMs <= 0) {
    return { shouldRetry: false, delayMs: 0, reason: "deadline_exceeded" };
  }

  const exponentialDelay = Math.min(
    policy.maxRetryDelayMs,
    policy.initialRetryDelayMs * Math.pow(policy.backoffMultiplier, attempt - 1)
  );

  let delayMs = exponentialDelay;
  if (policy.jitterEnabled) {
    const clampedRandom = Math.max(0, Math.min(1, randomFn()));
    delayMs = Math.round(exponentialDelay * (0.5 + 0.5 * clampedRandom));
  }

  delayMs = Math.min(delayMs, policy.maxRetryDelayMs);

  if (retryAfterMs !== undefined && retryAfterMs > 0) {
    const boundedRetryAfter = Math.min(retryAfterMs, policy.maxRetryAfterMs);
    delayMs = Math.max(delayMs, boundedRetryAfter);
  }

  if (delayMs >= remainingDeadlineMs) {
    return {
      shouldRetry: false,
      delayMs: 0,
      reason: "insufficient_deadline_remaining",
    };
  }

  return {
    shouldRetry: true,
    delayMs,
  };
}
