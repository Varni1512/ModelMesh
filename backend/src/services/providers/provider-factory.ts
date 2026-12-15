import { getGroqConfig } from "../../config/providers.js";
import { UnsupportedProviderError } from "../../utils/errors.js";
import { GroqAdapter } from "./adapters/groq.adapter.js";
import type { LLMProvider } from "./interfaces/llm-provider.interface.js";

/**
 * Centralizes provider adapter instantiation and per-provider configuration validation.
 */
export class ProviderFactory {
  public createProvider(providerId: string): LLMProvider {
    switch (providerId) {
      case "groq": {
        const config = getGroqConfig();
        return new GroqAdapter(config);
      }
      case "openai":
      case "gemini":
      default:
        throw new UnsupportedProviderError(providerId);
    }
  }
}
