import type {
  ChatCompletionResponse,
  ProviderCompletionRequest,
  ProviderId,
} from "../../../types/llm.types.js";
import type { ModelCapability } from "../../routing/routing.types.js";

export type DiscoveredAvailabilityStatus =
  | "AVAILABLE"
  | "RATE_LIMITED"
  | "QUOTA_EXHAUSTED"
  | "UNAVAILABLE"
  | "DEPRECATED"
  | "UNKNOWN";

export type DiscoveredFreeTierStatus =
  | "CONFIRMED"
  | "NOT_CONFIRMED"
  | "PAID"
  | "UNKNOWN";

export interface DiscoveredProviderModel {
  providerId: ProviderId;
  modelId: string;
  displayName: string;
  capabilities: ModelCapability[];
  inputModalities: string[];
  outputModalities: string[];
  contextWindow: number;
  maxOutputTokens: number;
  supportsStreaming: boolean;
  supportsToolCalling: boolean;
  lifecycleStatus: "ACTIVE" | "DEPRECATED" | "UNKNOWN";
  availabilityStatus: DiscoveredAvailabilityStatus;
  freeTierStatus: DiscoveredFreeTierStatus;
  inputPricePerMillion?: number;
  outputPricePerMillion?: number;
  discoveredAt: string;
}

/**
 * Provider-independent contract for all LLM provider adapters.
 * Core services depend on this interface rather than provider-specific SDKs.
 */
export interface LLMProvider {
  readonly providerId: ProviderId;
  getDefaultModel(): string;
  generateCompletion(
    request: ProviderCompletionRequest
  ): Promise<ChatCompletionResponse>;
  discoverModels?(): Promise<DiscoveredProviderModel[]>;
}
