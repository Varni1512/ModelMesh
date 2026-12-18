import type { CacheService } from "../modules/cache/cache.service.js";
import {
  createExecutionConfig,
  type ExecutionConfigOverrides,
} from "../modules/execution/execution.config.js";
import { ExecutionOrchestrator } from "../modules/execution/execution.orchestrator.js";
import type { ExecutionLogger } from "../modules/execution/execution.types.js";
import type { ProviderRateLimiter } from "../modules/rate-limit/provider-rate-limiter.js";
import type {
  ChatCompletionRequest,
  ChatCompletionResponse,
} from "../types/llm.types.js";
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
}

/**
 * Core chat completion service.
 * Coordinates caching, route selection via RouterInterface, and resilient execution via ExecutionOrchestrator.
 */
export class ChatService {
  private readonly routingEngine: RouterInterface;
  private readonly latencyTracker: LatencyTracker;
  private readonly healthTracker: ProviderHealthTracker;
  private readonly executionOrchestrator: ExecutionOrchestrator;
  private readonly cacheService?: CacheService;

  constructor(
    private readonly providerRegistry: ProviderRegistry,
    options: ChatServiceOptions = {}
  ) {
    this.latencyTracker = options.latencyTracker ?? new InMemoryLatencyTracker();
    this.healthTracker =
      options.healthTracker ?? new InMemoryProviderHealthTracker();
    this.cacheService = options.cacheService;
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

  public async createCompletion(
    request: ChatCompletionRequest
  ): Promise<ChatCompletionResponse> {
    if (this.cacheService) {
      const cached = await this.cacheService.get(request);
      if (cached) {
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

    const response = await this.executionOrchestrator.execute({
      candidates,
      request,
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
  }
}
