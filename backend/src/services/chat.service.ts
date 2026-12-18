import { v4 as uuidv4 } from "uuid";
import type { CacheService } from "../modules/cache/cache.service.js";
import {
  createExecutionConfig,
  type ExecutionConfigOverrides,
} from "../modules/execution/execution.config.js";
import { ExecutionOrchestrator } from "../modules/execution/execution.orchestrator.js";
import type { ExecutionLogger } from "../modules/execution/execution.types.js";
import type { ProviderRateLimiter } from "../modules/rate-limit/provider-rate-limiter.js";
import {
  toPrismaProviderType,
  type UsageService,
} from "../modules/usage/usage.service.js";
import type {
  ChatCompletionRequest,
  ChatCompletionResponse,
} from "../types/llm.types.js";
import { AppError } from "../utils/errors.js";
import type { ProviderRegistry } from "./providers/provider-registry.js";
import {
  InMemoryLatencyTracker,
  type LatencyTracker,
} from "./routing/latency-tracker.js";
import {
  InMemoryProviderHealthTracker,
  type ProviderHealthTracker,
} from "./routing/provider-health.js";
import type { RouterInterface } from "./routing/router.interface.js";
import { RoutingEngine } from "./routing/routing.engine.js";
import type { RoutingConfig, RoutingStrategy } from "./routing/routing.types.js";

export interface ChatServiceOptions {
  routingEngine?: RouterInterface;
  latencyTracker?: LatencyTracker;
  healthTracker?: ProviderHealthTracker;
  executionOrchestrator?: ExecutionOrchestrator;
  executionConfig?: ExecutionConfigOverrides;
  logger?: ExecutionLogger;
  cacheService?: CacheService;
  providerRateLimiter?: ProviderRateLimiter;
  usageService?: UsageService;
  defaultTenantIdResolver?: () => Promise<string | null>;
}

/**
 * Core chat completion service.
 * Coordinates caching, route selection via RouterInterface, resilient execution
 * via ExecutionOrchestrator, and non-blocking usage persistence.
 */
export class ChatService {
  private readonly routingEngine: RouterInterface;
  private readonly latencyTracker: LatencyTracker;
  private readonly healthTracker: ProviderHealthTracker;
  private readonly executionOrchestrator: ExecutionOrchestrator;
  private readonly cacheService?: CacheService;
  private readonly usageService?: UsageService;
  private readonly defaultTenantIdResolver?: () => Promise<string | null>;

  constructor(
    private readonly providerRegistry: ProviderRegistry,
    options: ChatServiceOptions = {}
  ) {
    this.latencyTracker = options.latencyTracker ?? new InMemoryLatencyTracker();
    this.healthTracker =
      options.healthTracker ?? new InMemoryProviderHealthTracker();
    this.cacheService = options.cacheService;
    this.usageService = options.usageService;
    this.defaultTenantIdResolver = options.defaultTenantIdResolver;
    this.routingEngine =
      options.routingEngine ??
      new RoutingEngine({
        providerRegistry: this.providerRegistry,
        latencyTracker: this.latencyTracker,
        healthTracker: this.healthTracker,
      });
    this.executionOrchestrator =
      options.executionOrchestrator ??
      new ExecutionOrchestrator({
        providerRegistry: this.providerRegistry,
        healthTracker: this.healthTracker,
        latencyTracker: this.latencyTracker,
        providerRateLimiter: options.providerRateLimiter,
        config: createExecutionConfig(options.executionConfig),
        logger: options.logger,
      });
  }

  private async resolveTenantId(
    request: ChatCompletionRequest
  ): Promise<string | null> {
    if (request.tenantId) {
      return request.tenantId;
    }
    if (this.defaultTenantIdResolver) {
      return this.defaultTenantIdResolver();
    }
    return null;
  }

  public async createCompletion(
    request: ChatCompletionRequest
  ): Promise<ChatCompletionResponse> {
    const requestId = request.requestId ?? uuidv4();
    const startTime = performance.now();

    if (this.cacheService) {
      const cached = await this.cacheService.get(request);
      if (cached) {
        const latencyMs = Math.max(0, Math.round(performance.now() - startTime));
        await this.persistUsage({
          request,
          requestId,
          provider: cached.provider,
          model: cached.model,
          strategy: cached.routing?.strategy ?? "explicit",
          inputTokens: cached.usage?.promptTokens ?? 0,
          outputTokens: cached.usage?.completionTokens ?? 0,
          totalTokens: cached.usage?.totalTokens ?? 0,
          estimatedCost: String(cached.routing?.estimatedCost?.amount ?? "0"),
          latencyMs,
          cacheHit: true,
          fallbackUsed: false,
          attemptCount: 1,
          status: "SUCCESS",
        });

        return {
          ...cached,
          cache: {
            hit: true,
            keyVersion: this.cacheService.getKeyVersion(),
            ttlSeconds: this.cacheService.getTtlSeconds(),
          },
        };
      }
    }

    const strategy: RoutingStrategy =
      request.routingStrategy ??
      request.routing?.strategy ??
      (request.provider === "auto" ? "balanced" : "explicit");

    const routingConfig: RoutingConfig = {
      ...request.routing,
      strategy,
    };

    const routingRequest = {
      provider: request.provider,
      model: request.model,
      messages: request.messages,
      maxTokens: request.maxTokens,
      routingConfig,
    };

    const candidates = this.routingEngine.selectRankedCandidates
      ? this.routingEngine.selectRankedCandidates(routingRequest)
      : [this.routingEngine.selectRoute(routingRequest)];

    try {
      const response = await this.executionOrchestrator.execute({
        candidates,
        request,
        correlationId: requestId,
      });

      await this.persistUsage({
        request,
        requestId,
        provider: response.provider,
        model: response.model,
        strategy: response.routing?.strategy ?? strategy,
        inputTokens: response.usage?.promptTokens ?? 0,
        outputTokens: response.usage?.completionTokens ?? 0,
        totalTokens: response.usage?.totalTokens ?? 0,
        estimatedCost: String(response.routing?.estimatedCost?.amount ?? "0"),
        latencyMs: response.routing?.totalLatencyMs ?? response.latencyMs,
        cacheHit: false,
        fallbackUsed: response.routing?.fallbackUsed ?? false,
        attemptCount: response.routing?.attemptCount ?? 1,
        status: "SUCCESS",
      });

      if (this.cacheService) {
        await this.cacheService.set(request, response);
        return {
          ...response,
          cache: {
            hit: false,
            keyVersion: this.cacheService.getKeyVersion(),
            ...(request.cache?.bypass ? { bypassed: true } : {}),
          },
        };
      }

      return response;
    } catch (error) {
      const latencyMs = Math.max(0, Math.round(performance.now() - startTime));
      const primary = candidates[0];
      const errorCode =
        error instanceof AppError ? error.code : "INTERNAL_ERROR";

      await this.persistUsage({
        request,
        requestId,
        provider: primary.provider,
        model: primary.model,
        strategy: primary.strategy,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedCost: "0",
        latencyMs,
        cacheHit: false,
        fallbackUsed: false,
        attemptCount: 1,
        status: "FAILED",
        errorCode,
      });

      throw error;
    }
  }

  private async persistUsage(params: {
    request: ChatCompletionRequest;
    requestId: string;
    provider: string;
    model: string;
    strategy: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    estimatedCost: string;
    latencyMs: number;
    cacheHit: boolean;
    fallbackUsed: boolean;
    attemptCount: number;
    status: "SUCCESS" | "FAILED";
    errorCode?: string;
  }): Promise<void> {
    if (!this.usageService) {
      return;
    }

    const tenantId = await this.resolveTenantId(params.request);
    if (!tenantId) {
      return;
    }

    await this.usageService.recordUsageSafely({
      tenantId,
      apiKeyId: params.request.apiKeyId ?? null,
      provider: toPrismaProviderType(params.provider),
      model: params.model,
      routingStrategy: params.strategy,
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      totalTokens: params.totalTokens,
      estimatedCost: params.estimatedCost,
      latencyMs: params.latencyMs,
      cacheHit: params.cacheHit,
      fallbackUsed: params.fallbackUsed,
      attemptCount: params.attemptCount,
      status: params.status,
      errorCode: params.errorCode ?? null,
      requestId: params.requestId,
    });
  }
}
