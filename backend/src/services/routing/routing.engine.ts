import {
  NoEligibleModelError,
  ProviderConfigurationError,
  UnsupportedModelError,
  UnsupportedProviderError,
} from "../../utils/errors.js";
import type { ProviderRegistry } from "../providers/provider-registry.js";
import { CostEstimator } from "./cost-estimator.js";
import {
  InMemoryLatencyTracker,
  type LatencyTracker,
} from "./latency-tracker.js";
import type { ModelAvailabilityTracker } from "./model-availability.js";
import { createDefaultModelCatalog, ModelCatalog } from "./model.catalog.js";
import {
  InMemoryProviderHealthTracker,
  type ProviderHealthTracker,
} from "./provider-health.js";
import type { RouterInterface } from "./router.interface.js";
import { rankCandidatesByStrategy } from "./routing.strategies.js";
import type {
  EvaluatedCandidate,
  ModelCatalogEntry,
  RoutingConfig,
  RoutingDecision,
  RoutingRequest,
} from "./routing.types.js";

export interface RoutingEngineDependencies {
  providerRegistry: ProviderRegistry;
  modelCatalog?: ModelCatalog;
  costEstimator?: CostEstimator;
  latencyTracker?: LatencyTracker;
  healthTracker?: ProviderHealthTracker;
  modelAvailabilityTracker?: ModelAvailabilityTracker;
}

/**
 * Evaluates eligible models and selects the optimal provider/model
 * based on the configured routing strategy and hard constraints.
 */
export class RoutingEngine implements RouterInterface {
  private readonly providerRegistry: ProviderRegistry;
  private readonly modelCatalog: ModelCatalog;
  private readonly costEstimator: CostEstimator;
  private readonly latencyTracker: LatencyTracker;
  private readonly healthTracker: ProviderHealthTracker;
  private readonly modelAvailabilityTracker?: ModelAvailabilityTracker;

  constructor(deps: RoutingEngineDependencies) {
    this.providerRegistry = deps.providerRegistry;
    this.modelCatalog = deps.modelCatalog ?? createDefaultModelCatalog();
    this.costEstimator = deps.costEstimator ?? new CostEstimator();
    this.latencyTracker = deps.latencyTracker ?? new InMemoryLatencyTracker();
    this.healthTracker =
      deps.healthTracker ?? new InMemoryProviderHealthTracker();
    this.modelAvailabilityTracker = deps.modelAvailabilityTracker;
  }

  public selectRoute(request: RoutingRequest): RoutingDecision {
    return this.selectRankedCandidates(request)[0];
  }

  public selectRankedCandidates(request: RoutingRequest): RoutingDecision[] {
    const { routingConfig } = request;
    if (routingConfig.strategy === "explicit") {
      const explicitDecision = this.selectExplicitRoute(request);
      if (routingConfig.fallbackEligible === true) {
        const alternatives = this.selectAutomaticRankedRoutes({
          ...request,
          provider: "auto",
          model: "auto",
          routingConfig: {
            ...routingConfig,
            strategy: "balanced",
          },
        }).filter(
          (candidate) =>
            !(
              candidate.provider === explicitDecision.provider &&
              candidate.model === explicitDecision.model
            )
        );
        return [explicitDecision, ...alternatives];
      }
      return [explicitDecision];
    }

    return this.selectAutomaticRankedRoutes(request);
  }

  private selectExplicitRoute(request: RoutingRequest): RoutingDecision {
    const { provider: providerId, model: requestedModel, routingConfig } =
      request;

    if (providerId === "auto") {
      throw new UnsupportedProviderError("auto");
    }

    if (
      request.usableProviders &&
      !request.usableProviders.includes(providerId as never)
    ) {
      if (!this.providerRegistry.has(providerId)) {
        throw new UnsupportedProviderError(providerId);
      }
      throw new ProviderConfigurationError(
        `Provider '${providerId}' is not configured or has been disabled for this tenant.`
      );
    }

    if (!this.providerRegistry.has(providerId)) {
      throw new UnsupportedProviderError(providerId);
    }

    const isDefaultAlias =
      !requestedModel ||
      requestedModel === "default" ||
      requestedModel === "auto";
    const resolvedModelId = isDefaultAlias
      ? this.providerRegistry.get(providerId).getDefaultModel()
      : requestedModel;

    const catalog = request.modelCatalogOverride ?? this.modelCatalog;
    let entry = catalog.findModel(providerId, resolvedModelId);

    if (!entry) {
      if (!isDefaultAlias) {
        throw new UnsupportedModelError(providerId, resolvedModelId);
      }

      // Allow configured default models or test mocks that are not statically cataloged
      entry = {
        providerId: providerId as never,
        modelId: resolvedModelId,
        displayName: resolvedModelId,
        inputPricePerMillionTokens: 0,
        outputPricePerMillionTokens: 0,
        maxContextWindow: 131_072,
        maxOutputTokens: 32_768,
        capabilities: ["text"],
        operational: true,
        initialLatencyEstimateMs: 500,
      };
    }

    if (!entry.operational) {
      throw new UnsupportedModelError(providerId, resolvedModelId);
    }

    const evaluated = this.evaluateCandidate(entry, request, 0);
    const rejectionReason = this.getConstraintRejectionReason(
      evaluated,
      request,
      routingConfig
    );

    if (rejectionReason) {
      throw new NoEligibleModelError(
        `Explicit model '${resolvedModelId}' on provider '${providerId}' is ineligible: ${rejectionReason}`
      );
    }

    return {
      provider: entry.providerId,
      model: entry.modelId,
      strategy: "explicit",
      estimatedCost: evaluated.estimatedCost,
      selectionReason: "Explicit provider and model selection",
      candidateCount: 1,
    };
  }

  private selectAutomaticRankedRoutes(
    request: RoutingRequest
  ): RoutingDecision[] {
    const { provider: requestedProvider, model: requestedModel, routingConfig } =
      request;

    if (
      requestedProvider !== "auto" &&
      !this.providerRegistry.has(requestedProvider)
    ) {
      throw new UnsupportedProviderError(requestedProvider);
    }

    const catalog = request.modelCatalogOverride ?? this.modelCatalog;
    const allOperational = catalog.listOperational();
    const scopedModels = allOperational.filter((entry) => {
      const providerUsable = request.usableProviders
        ? request.usableProviders.includes(entry.providerId)
        : this.providerRegistry.isAvailable(entry.providerId);
      if (!providerUsable) {
        return false;
      }
      if (
        requestedProvider !== "auto" &&
        entry.providerId !== requestedProvider
      ) {
        return false;
      }
      if (
        requestedModel &&
        requestedModel !== "auto" &&
        requestedModel !== "default" &&
        entry.modelId !== requestedModel
      ) {
        return false;
      }
      return true;
    });

    if (scopedModels.length === 0) {
      if (
        requestedProvider !== "auto" &&
        requestedModel &&
        requestedModel !== "auto" &&
        requestedModel !== "default"
      ) {
        throw new UnsupportedModelError(requestedProvider, requestedModel);
      }
      throw new NoEligibleModelError(
        "No operational models are currently available for routing."
      );
    }

    const priorityList = this.buildPriorityList(routingConfig);
    const eligible: EvaluatedCandidate[] = [];

    for (const entry of scopedModels) {
      const priorityIndex = this.getPriorityIndex(
        entry.providerId,
        priorityList
      );
      const evaluated = this.evaluateCandidate(entry, request, priorityIndex);
      const rejection = this.getConstraintRejectionReason(
        evaluated,
        request,
        routingConfig
      );

      if (!rejection) {
        eligible.push(evaluated);
      }
    }

    if (eligible.length === 0) {
      throw new NoEligibleModelError(
        "No eligible provider or model satisfies all routing constraints."
      );
    }

    const { ranked, reason } = rankCandidatesByStrategy(
      routingConfig.strategy,
      eligible,
      routingConfig.weights
    );

    return ranked.map((candidate) => ({
      provider: candidate.model.providerId,
      model: candidate.model.modelId,
      strategy: routingConfig.strategy,
      estimatedCost: candidate.estimatedCost,
      selectionReason: reason,
      candidateCount: eligible.length,
    }));
  }

  private buildPriorityList(routingConfig: RoutingConfig): string[] {
    const list: string[] = [];
    if (routingConfig.preferredProvider) {
      list.push(routingConfig.preferredProvider);
    }
    if (routingConfig.providerPriority) {
      for (const p of routingConfig.providerPriority) {
        if (!list.includes(p)) {
          list.push(p);
        }
      }
    }
    return list;
  }

  private getPriorityIndex(providerId: string, priorityList: string[]): number {
    const idx = priorityList.indexOf(providerId);
    return idx === -1 ? priorityList.length : idx;
  }

  private evaluateCandidate(
    model: ModelCatalogEntry,
    request: RoutingRequest,
    priorityIndex: number
  ): EvaluatedCandidate {
    const estimatedCost = this.costEstimator.estimateCost(
      model,
      request.messages,
      request.maxTokens
    );

    const latencyInfo = this.latencyTracker.getEffectiveLatency(
      model.providerId,
      model.modelId,
      model.initialLatencyEstimateMs
    );

    const health = this.healthTracker.getHealthStatus(model.providerId);

    return {
      model,
      estimatedCost,
      effectiveLatencyMs: latencyInfo.latencyMs,
      hasObservedLatency: latencyInfo.observed,
      availabilityScore: health.availabilityScore,
      hasObservedHealth: health.hasObservations,
      priorityIndex,
    };
  }

  private getConstraintRejectionReason(
    candidate: EvaluatedCandidate,
    request: RoutingRequest,
    config: RoutingConfig
  ): string | undefined {
    const { model, estimatedCost, effectiveLatencyMs } = candidate;

    if (!this.healthTracker.isEligible(model.providerId)) {
      return `provider '${model.providerId}' is currently in health cooldown`;
    }

    if (
      this.modelAvailabilityTracker &&
      !this.modelAvailabilityTracker.isModelAvailable(
        model.providerId,
        model.modelId
      )
    ) {
      return `model '${model.modelId}' on provider '${model.providerId}' is currently unavailable`;
    }

    if (config.requiredCapabilities && config.requiredCapabilities.length > 0) {
      const missing = config.requiredCapabilities.filter(
        (cap) => !model.capabilities.includes(cap)
      );
      if (missing.length > 0) {
        return `missing required capabilities: ${missing.join(", ")}`;
      }
    }

    const totalEstimatedTokens =
      estimatedCost.estimatedInputTokens + estimatedCost.estimatedOutputTokens;
    if (totalEstimatedTokens > model.maxContextWindow) {
      return `estimated token count (${totalEstimatedTokens}) exceeds context window (${model.maxContextWindow})`;
    }

    if (
      request.maxTokens !== undefined &&
      request.maxTokens > model.maxOutputTokens
    ) {
      return `requested maxTokens (${request.maxTokens}) exceeds model limit (${model.maxOutputTokens})`;
    }

    if (
      config.maxEstimatedCost !== undefined &&
      estimatedCost.amount > config.maxEstimatedCost
    ) {
      return `estimated cost (${estimatedCost.amount}) exceeds maxEstimatedCost (${config.maxEstimatedCost})`;
    }

    if (
      config.maxLatencyMs !== undefined &&
      effectiveLatencyMs > config.maxLatencyMs
    ) {
      return `effective latency (${effectiveLatencyMs}ms) exceeds maxLatencyMs (${config.maxLatencyMs}ms)`;
    }

    return undefined;
  }
}
