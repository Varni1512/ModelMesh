import {
  createExecutionConfig,
  type ExecutionConfigOverrides,
} from "../modules/execution/execution.config.js";
import { ExecutionOrchestrator } from "../modules/execution/execution.orchestrator.js";
import type { ExecutionLogger } from "../modules/execution/execution.types.js";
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
}

/**
 * Core chat completion service.
 * Coordinates route selection via RouterInterface and resilient execution via ExecutionOrchestrator.
 */
export class ChatService {
  private readonly routingEngine: RouterInterface;
  private readonly latencyTracker: LatencyTracker;
  private readonly healthTracker: ProviderHealthTracker;
  private readonly executionOrchestrator: ExecutionOrchestrator;

  constructor(
    private readonly providerRegistry: ProviderRegistry,
    options: ChatServiceOptions = {}
  ) {
    this.latencyTracker = options.latencyTracker ?? new InMemoryLatencyTracker();
    this.healthTracker =
      options.healthTracker ?? new InMemoryProviderHealthTracker();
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
        config: createExecutionConfig(options.executionConfig),
        logger: options.logger,
      });
  }

  public async createCompletion(
    request: ChatCompletionRequest
  ): Promise<ChatCompletionResponse> {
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

    return this.executionOrchestrator.execute({
      candidates,
      request,
    });
  }
}
