import type { ChatMessage, ProviderId } from "../../types/llm.types.js";

export type RoutingStrategy =
  | "cost_optimized"
  | "latency_optimized"
  | "availability_optimized"
  | "balanced"
  | "explicit";

export type ModelCapability =
  | "text"
  | "streaming"
  | "structured_output"
  | "tool_calling"
  | "vision";

export interface ModelCatalogEntry {
  providerId: ProviderId;
  modelId: string;
  displayName: string;
  /** Configurable sample price per 1M input tokens (not guaranteed live vendor pricing). */
  inputPricePerMillionTokens: number;
  /** Configurable sample price per 1M output tokens (not guaranteed live vendor pricing). */
  outputPricePerMillionTokens: number;
  maxContextWindow: number;
  maxOutputTokens: number;
  capabilities: readonly ModelCapability[];
  /** True only when the provider adapter is implemented and model is enabled. */
  operational: boolean;
  /** Deterministic fallback latency estimate (ms) used when no historical samples exist. */
  initialLatencyEstimateMs: number;
}

export interface StrategyWeights {
  cost: number;
  latency: number;
  availability: number;
}

export interface RoutingConfig {
  strategy: RoutingStrategy;
  preferredProvider?: string;
  preferredModel?: string;
  maxEstimatedCost?: number;
  maxLatencyMs?: number;
  fallbackEligible?: boolean;
  providerPriority?: string[];
  requiredCapabilities?: ModelCapability[];
  weights?: Partial<StrategyWeights>;
}

export interface RoutingRequest {
  provider: string;
  model?: string;
  messages: readonly ChatMessage[];
  maxTokens?: number;
  routingConfig: RoutingConfig;
  usableProviders?: readonly ProviderId[];
  modelCatalogOverride?: import("./model.catalog.js").ModelCatalog;
}

export interface EstimatedCost {
  amount: number;
  currency: string;
  isEstimate: true;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
}

export interface RoutingMetadata {
  provider: ProviderId;
  model: string;
  strategy: RoutingStrategy;
  executionMode?: "BYOK" | "MANAGED";
  estimatedCost: {
    amount: number;
    currency: string;
  };
  selectionReason: string;
  originalProvider?: ProviderId;
  originalModel?: string;
  fallbackUsed?: boolean;
  attemptCount?: number;
  retryCount?: number;
  attemptedProviders?: string[];
  attemptedModels?: string[];
  totalLatencyMs?: number;
}

export interface RoutingDecision extends RoutingMetadata {
  estimatedCost: EstimatedCost;
  candidateCount: number;
}

export interface EvaluatedCandidate {
  model: ModelCatalogEntry;
  estimatedCost: EstimatedCost;
  effectiveLatencyMs: number;
  hasObservedLatency: boolean;
  availabilityScore: number;
  hasObservedHealth: boolean;
  priorityIndex: number;
}
