import {
  getAnthropicConfig,
  getGeminiConfig,
  getGroqConfig,
  getOpenAIConfig,
} from "../../config/providers.js";
import { UnsupportedProviderError } from "../../utils/errors.js";
import { AnthropicAdapter } from "./adapters/anthropic.adapter.js";
import { GeminiAdapter } from "./adapters/gemini.adapter.js";
import { GroqAdapter } from "./adapters/groq.adapter.js";
import { OpenAIAdapter } from "./adapters/openai.adapter.js";
import type { LLMProvider } from "./interfaces/llm-provider.interface.js";

/**
 * Centralizes provider adapter instantiation and per-provider configuration validation.
 */
export class ProviderFactory {
  public createProvider(providerId: string): LLMProvider {
    switch (providerId) {
      case "groq":
        return new GroqAdapter(getGroqConfig());
      case "openai":
        return new OpenAIAdapter(getOpenAIConfig());
      case "gemini":
        return new GeminiAdapter(getGeminiConfig());
      case "anthropic":
        return new AnthropicAdapter(getAnthropicConfig());
      default:
        throw new UnsupportedProviderError(providerId);
    }
  }
}
