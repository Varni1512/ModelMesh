import { v4 as uuidv4 } from "uuid";
import type { LLMProvider } from "../../services/providers/interfaces/llm-provider.interface.js";
import type { ProviderRegistry } from "../../services/providers/provider-registry.js";
import type { LatencyTracker } from "../../services/routing/latency-tracker.js";
import type { ModelAvailabilityTracker } from "../../services/routing/model-availability.js";
import type { ProviderHealthTracker } from "../../services/routing/provider-health.js";
import type { RoutingDecision } from "../../services/routing/routing.types.js";
import type {
  ChatCompletionRequest,
  ChatCompletionResponse,
  ProviderId,
} from "../../types/llm.types.js";
import {
  type AppError,
  ExecutionDeadlineExceededError,
  NoEligibleModelError,
} from "../../utils/errors.js";
import type { ProviderRateLimiter } from "../rate-limit/provider-rate-limiter.js";
import { classifyError } from "./error.classifier.js";
import { createExecutionConfig } from "./execution.config.js";
import { ConsoleExecutionLogger } from "./execution.logger.js";
import type {
  ErrorCategory,
  ExecutionConfig,
  ExecutionLogger,
} from "./execution.types.js";
import { FallbackManager } from "./fallback.manager.js";
import { evaluateRetry } from "./retry.policy.js";
import {
  defaultSleep,
  type NowFn,
  type RandomFn,
  type SleepFn,
} from "./retry.utils.js";

export interface ResolvedProviderExecution {
  adapter: LLMProvider;
  executionMode: "BYOK" | "MANAGED";
}

export type TenantProviderResolver = (
  providerId: ProviderId,
  tenantId?: string,
  accountMode?: "BYOK" | "MANAGED" | null
) => Promise<ResolvedProviderExecution>;

export interface ExecutionOrchestratorDependencies {
  providerRegistry: ProviderRegistry;
  healthTracker: ProviderHealthTracker;
  latencyTracker: LatencyTracker;
  providerRateLimiter?: ProviderRateLimiter;
  providerResolver?: TenantProviderResolver;
  modelAvailabilityTracker?: ModelAvailabilityTracker;
  config?: ExecutionConfig;
  logger?: ExecutionLogger;
  sleepFn?: SleepFn;
  nowFn?: NowFn;
  randomFn?: RandomFn;
}

export interface ExecuteRequestParams {
  candidates: readonly RoutingDecision[];
  request: ChatCompletionRequest;
  correlationId?: string;
}

/**
 * Orchestrates provider execution with bounded retries, circuit breaking,
 * deadline enforcement, and intelligent fallback across ranked candidates.
 */
export class ExecutionOrchestrator {
  private readonly providerRegistry: ProviderRegistry;
  private readonly healthTracker: ProviderHealthTracker;
  private readonly latencyTracker: LatencyTracker;
  private readonly providerRateLimiter?: ProviderRateLimiter;
  private readonly providerResolver?: TenantProviderResolver;
  private readonly modelAvailabilityTracker?: ModelAvailabilityTracker;
  private readonly config: ExecutionConfig;
  private readonly logger: ExecutionLogger;
  private readonly sleepFn: SleepFn;
  private readonly nowFn: NowFn;
  private readonly randomFn: RandomFn;

  constructor(deps: ExecutionOrchestratorDependencies) {
    this.providerRegistry = deps.providerRegistry;
    this.healthTracker = deps.healthTracker;
    this.latencyTracker = deps.latencyTracker;
    this.providerRateLimiter = deps.providerRateLimiter;
    this.providerResolver = deps.providerResolver;
    this.modelAvailabilityTracker = deps.modelAvailabilityTracker;
    this.config = deps.config ?? createExecutionConfig();
    this.logger = deps.logger ?? new ConsoleExecutionLogger();
    this.sleepFn = deps.sleepFn ?? defaultSleep;
    this.nowFn = deps.nowFn ?? Date.now;
    this.randomFn = deps.randomFn ?? Math.random;
  }

  public async execute(
    params: ExecuteRequestParams
  ): Promise<ChatCompletionResponse> {
    const { candidates, request } = params;
    if (candidates.length === 0) {
      throw new NoEligibleModelError();
    }

    const correlationId = params.correlationId ?? uuidv4();
    const startTime = this.nowFn();
    const effectiveDeadlineMs = Math.min(
      this.config.retry.maxExecutionDeadlineMs,
      request.timeoutMs ?? this.config.retry.maxExecutionDeadlineMs
    );
    const deadlineAt = startTime + effectiveDeadlineMs;

    const originalCandidate = candidates[0];
    const fallbackManager = new FallbackManager(
      candidates,
      this.config.retry.maxFallbackProviders
    );

    const attemptedProviders: string[] = [];
    const attemptedModels: string[] = [];
    let attemptCount = 0;
    let retryCount = 0;
    let lastError: AppError | undefined;
    let lastFailureCategory: ErrorCategory | undefined;
    const circuitBreaker = this.healthTracker.getCircuitBreaker();

    while (true) {
      const candidate = fallbackManager.getNextCandidate((providerId) =>
        this.healthTracker.isEligible(providerId, this.nowFn())
      );

      if (!candidate) {
        break;
      }

      if (attemptedProviders.length > 0) {
        this.logger.log({
          timestamp: new Date(this.nowFn()).toISOString(),
          correlationId,
          event: "fallback.selected",
          provider: candidate.provider,
          model: candidate.model,
        });
      }

      if (!attemptedProviders.includes(candidate.provider)) {
        attemptedProviders.push(candidate.provider);
      }
      attemptedModels.push(candidate.model);

      if (this.providerRateLimiter) {
        try {
          await this.providerRateLimiter.acquire(candidate.provider);
        } catch (err) {
          lastError = classifyError(err, candidate.provider).appError;
          continue;
        }
      }

      let provider: LLMProvider;
      let executionMode: "BYOK" | "MANAGED" = "MANAGED";

      if (this.providerResolver) {
        try {
          const resolved = await this.providerResolver(
            candidate.provider,
            request.tenantId,
            request.accountMode
          );
          provider = resolved.adapter;
          executionMode = resolved.executionMode;
        } catch (err) {
          lastError = classifyError(err, candidate.provider).appError;
          if (!classifyError(err, candidate.provider).retryable) {
            throw lastError;
          }
          continue;
        }
      } else {
        provider = this.providerRegistry.get(candidate.provider);
      }

      for (
        let attempt = 1;
        attempt <= this.config.retry.maxAttemptsPerProvider;
        attempt += 1
      ) {
        const remainingMs = deadlineAt - this.nowFn();
        if (remainingMs <= 0) {
          this.logger.log({
            timestamp: new Date(this.nowFn()).toISOString(),
            correlationId,
            event: "request.deadline_exceeded",
            provider: candidate.provider,
            model: candidate.model,
          });
          throw new ExecutionDeadlineExceededError();
        }

        const permit = circuitBreaker.acquirePermit(
          candidate.provider,
          correlationId,
          this.nowFn()
        );

        if (!permit) {
          break;
        }

        attemptCount += 1;
        if (attempt > 1) {
          retryCount += 1;
        }

        const abortController = new AbortController();
        const deadlineTimer = setTimeout(() => {
          abortController.abort(new ExecutionDeadlineExceededError());
        }, remainingMs);

        this.logger.log({
          timestamp: new Date(this.nowFn()).toISOString(),
          correlationId,
          event: "provider.execution.started",
          provider: candidate.provider,
          model: candidate.model,
          attempt,
        });

        try {
          const response = await provider.generateCompletion({
            model: candidate.model,
            messages: request.messages,
            temperature: request.temperature,
            maxTokens: request.maxTokens,
            timeoutMs: Math.min(
              request.timeoutMs ?? remainingMs,
              remainingMs
            ),
            signal: abortController.signal,
          });

          clearTimeout(deadlineTimer);
          permit.release();
          this.healthTracker.recordSuccess(candidate.provider, this.nowFn());
          this.latencyTracker.recordLatency(
            candidate.provider,
            candidate.model,
            response.latencyMs
          );

          const totalLatencyMs = Math.max(0, this.nowFn() - startTime);

          this.logger.log({
            timestamp: new Date(this.nowFn()).toISOString(),
            correlationId,
            event: "provider.execution.succeeded",
            provider: candidate.provider,
            model: candidate.model,
            attempt,
            latencyMs: response.latencyMs,
          });

          const fallbackUsed =
            candidate.provider !== originalCandidate.provider ||
            candidate.model !== originalCandidate.model;

          return {
            ...response,
            routing: {
              strategy: candidate.strategy,
              provider: candidate.provider,
              model: candidate.model,
              executionMode,
              originalProvider: originalCandidate.provider,
              originalModel: originalCandidate.model,
              fallbackUsed,
              attemptCount,
              retryCount,
              attemptedProviders,
              attemptedModels,
              totalLatencyMs,
              estimatedCost: {
                amount: candidate.estimatedCost.amount,
                currency: candidate.estimatedCost.currency,
              },
              selectionReason: candidate.selectionReason,
            },
          };
        } catch (error) {
          clearTimeout(deadlineTimer);
          permit.release();

          if (abortController.signal.aborted && this.nowFn() >= deadlineAt) {
            this.logger.log({
              timestamp: new Date(this.nowFn()).toISOString(),
              correlationId,
              event: "request.deadline_exceeded",
              provider: candidate.provider,
              model: candidate.model,
              attempt,
            });
            throw new ExecutionDeadlineExceededError();
          }

          const classified = classifyError(error, candidate.provider);
          this.healthTracker.recordFailure(
            candidate.provider,
            this.nowFn(),
            classified.countsTowardCircuitBreaker
          );
          lastError = classified.appError;
          lastFailureCategory = classified.category;

          if (
            classified.category === "model_unavailable" &&
            this.modelAvailabilityTracker
          ) {
            this.modelAvailabilityTracker.markUnavailable(
              candidate.provider,
              candidate.model,
              undefined,
              this.nowFn()
            );
          }

          this.logger.log({
            timestamp: new Date(this.nowFn()).toISOString(),
            correlationId,
            event: "provider.execution.failed",
            provider: candidate.provider,
            model: candidate.model,
            attempt,
            category: classified.category,
          });

          if (!classified.retryable) {
            if (classified.fallbackEligible) {
              break;
            }
            throw classified.appError;
          }

          const retryDecision = evaluateRetry({
            attempt,
            retryable: classified.retryable,
            policy: this.config.retry,
            remainingDeadlineMs: deadlineAt - this.nowFn(),
            retryAfterMs: classified.retryAfterMs,
            randomFn: this.randomFn,
          });

          if (!retryDecision.shouldRetry) {
            this.logger.log({
              timestamp: new Date(this.nowFn()).toISOString(),
              correlationId,
              event: "retry.exhausted",
              provider: candidate.provider,
              model: candidate.model,
              attempt,
              reason: retryDecision.reason,
            });

            if (retryDecision.reason === "deadline_exceeded") {
              throw new ExecutionDeadlineExceededError();
            }
            break;
          }

          this.logger.log({
            timestamp: new Date(this.nowFn()).toISOString(),
            correlationId,
            event: "retry.scheduled",
            provider: candidate.provider,
            model: candidate.model,
            attempt,
            delayMs: retryDecision.delayMs,
          });

          await this.sleepFn(retryDecision.delayMs);
        }
      }
    }

    if (lastError) {
      if (!lastError.details) {
        (lastError as { details?: Array<{ path: string; message: string }> }).details = [
          {
            path: "execution",
            message: `Attempted providers=[${attemptedProviders.join(", ")}] models=[${attemptedModels.join(", ")}] fallbackAttempted=${attemptedModels.length > 1} category=${lastFailureCategory ?? "unknown"} requestId=${correlationId}`,
          },
        ];
      }
      throw lastError;
    }

    throw new NoEligibleModelError(
      "No eligible provider is currently available to execute the request."
    );
  }
}
