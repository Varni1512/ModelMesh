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
}

/**
 * Core chat completion service.
 * Coordinates route selection via RouterInterface, provider execution via LLMProvider,
 * and health/latency observation recording.
 */
export class ChatService {
  private readonly routingEngine: RouterInterface;
  private readonly latencyTracker: LatencyTracker;
  private readonly healthTracker: ProviderHealthTracker;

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

    const decision = this.routingEngine.selectRoute({
      provider: request.provider,
      model: request.model,
      messages: request.messages,
      maxTokens: request.maxTokens,
      routingConfig,
    });

    const provider = this.providerRegistry.get(decision.provider);

    try {
      const response = await provider.generateCompletion({
        model: decision.model,
        messages: request.messages,
        temperature: request.temperature,
        maxTokens: request.maxTokens,
        timeoutMs: request.timeoutMs,
      });

      this.healthTracker.recordSuccess(decision.provider);
      this.latencyTracker.recordLatency(
        decision.provider,
        decision.model,
        response.latencyMs
      );

      return {
        ...response,
        routing: {
          provider: decision.provider,
          model: decision.model,
          strategy: decision.strategy,
          estimatedCost: {
            amount: decision.estimatedCost.amount,
            currency: decision.estimatedCost.currency,
          },
          selectionReason: decision.selectionReason,
        },
      };
    } catch (error) {
      this.healthTracker.recordFailure(decision.provider);
      throw error;
    }
  }
}
