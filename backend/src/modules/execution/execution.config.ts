import { env } from "../../config/env.js";
import type { ExecutionConfig } from "./execution.types.js";

export interface ExecutionConfigOverrides {
  retry?: Partial<ExecutionConfig["retry"]>;
  circuitBreaker?: Partial<ExecutionConfig["circuitBreaker"]>;
}

export function createExecutionConfig(
  overrides: ExecutionConfigOverrides = {}
): ExecutionConfig {
  return {
    retry: {
      maxAttemptsPerProvider:
        overrides.retry?.maxAttemptsPerProvider ??
        env.execution.maxAttemptsPerProvider,
      maxFallbackProviders:
        overrides.retry?.maxFallbackProviders ??
        env.execution.maxFallbackProviders,
      initialRetryDelayMs:
        overrides.retry?.initialRetryDelayMs ??
        env.execution.initialRetryDelayMs,
      backoffMultiplier:
        overrides.retry?.backoffMultiplier ?? env.execution.backoffMultiplier,
      maxRetryDelayMs:
        overrides.retry?.maxRetryDelayMs ?? env.execution.maxRetryDelayMs,
      jitterEnabled:
        overrides.retry?.jitterEnabled ?? env.execution.jitterEnabled,
      maxExecutionDeadlineMs:
        overrides.retry?.maxExecutionDeadlineMs ??
        env.execution.maxExecutionDeadlineMs,
      maxRetryAfterMs:
        overrides.retry?.maxRetryAfterMs ?? env.execution.maxRetryAfterMs,
    },
    circuitBreaker: {
      failureThreshold:
        overrides.circuitBreaker?.failureThreshold ??
        env.execution.circuitFailureThreshold,
      openDurationMs:
        overrides.circuitBreaker?.openDurationMs ??
        env.execution.circuitOpenDurationMs,
      halfOpenMaxProbes:
        overrides.circuitBreaker?.halfOpenMaxProbes ??
        env.execution.circuitHalfOpenMaxProbes,
    },
  };
}
