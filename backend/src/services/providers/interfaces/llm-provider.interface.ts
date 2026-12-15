import type {
  ChatCompletionResponse,
  ProviderCompletionRequest,
  ProviderId,
} from "../../../types/llm.types.js";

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
}
