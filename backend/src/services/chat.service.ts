import type {
  ChatCompletionRequest,
  ChatCompletionResponse,
} from "../types/llm.types.js";
import type { ProviderRegistry } from "./providers/provider-registry.js";

/**
 * Core chat completion service.
 * Depends only on ProviderRegistry and the provider-independent LLMProvider interface.
 */
export class ChatService {
  constructor(private readonly providerRegistry: ProviderRegistry) {}

  public async createCompletion(
    request: ChatCompletionRequest
  ): Promise<ChatCompletionResponse> {
    const provider = this.providerRegistry.get(request.provider);

    return provider.generateCompletion({
      model: request.model,
      messages: request.messages,
      temperature: request.temperature,
      maxTokens: request.maxTokens,
      timeoutMs: request.timeoutMs,
    });
  }
}
