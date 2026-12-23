import type { AppError } from "../../utils/errors.js";

export interface RetryPolicyConfig {
  maxAttemptsPerProvider: number;
  maxFallbackProviders: number;
  initialRetryDelayMs: number;
  backoffMultiplier: number;
  maxRetryDelayMs: number;
  jitterEnabled: boolean;
  maxExecutionDeadlineMs: number;
  maxRetryAfterMs: number;
}

export interface CircuitBreakerConfig {
  failureThreshold: number;
  openDurationMs: number;
  halfOpenMaxProbes: number;
}

export interface ExecutionConfig {
  retry: RetryPolicyConfig;
  circuitBreaker: CircuitBreakerConfig;
}

export type ErrorCategory =
  | "rate_limit"
  | "quota_exceeded"
  | "timeout"
  | "connection"
  | "upstream_5xx"
  | "auth"
  | "invalid_request"
  | "model_unavailable"
  | "unsupported_provider"
  | "unsupported_model"
  | "configuration"
  | "validation"
  | "deadline_exceeded"
  | "unknown";

export interface ClassifiedError {
  retryable: boolean;
  fallbackEligible: boolean;
  countsTowardCircuitBreaker: boolean;
  category: ErrorCategory;
  retryAfterMs?: number;
  appError: AppError;
}

export type ExecutionLogEvent =
  | "provider.execution.started"
  | "provider.execution.succeeded"
  | "provider.execution.failed"
  | "retry.scheduled"
  | "retry.exhausted"
  | "fallback.selected"
  | "circuit.opened"
  | "circuit.half_open"
  | "circuit.closed"
  | "request.deadline_exceeded";

export interface ExecutionLogEntry {
  timestamp: string;
  correlationId: string;
  event: ExecutionLogEvent;
  provider?: string;
  model?: string;
  attempt?: number;
  delayMs?: number;
  latencyMs?: number;
  state?: string;
  reason?: string;
  category?: ErrorCategory;
}

export interface ExecutionLogger {
  log(entry: ExecutionLogEntry): void;
}
