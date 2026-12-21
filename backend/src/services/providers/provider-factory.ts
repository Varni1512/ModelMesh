import { env } from "../../config/env.js";
import {
  getAnthropicConfig,
  getGeminiConfig,
  getGroqConfig,
  getOpenAIConfig,
} from "../../config/providers.js";
import type { ProviderId } from "../../types/llm.types.js";
import { UnsupportedProviderError } from "../../utils/errors.js";
import { AnthropicAdapter } from "./adapters/anthropic.adapter.js";
import { GeminiAdapter } from "./adapters/gemini.adapter.js";
import { GroqAdapter } from "./adapters/groq.adapter.js";
import { OpenAIAdapter } from "./adapters/openai.adapter.js";
import type { LLMProvider } from "./interfaces/llm-provider.interface.js";

export interface DynamicProviderCredentials {
  apiKey: string;
  defaultModel?: string;
  timeoutMs?: number;
}

/**
 * Centralizes provider adapter instantiation for both MANAGED and tenant BYOK credentials.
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

  public createProviderWithCredentials(
    providerId: ProviderId,
    credentials: DynamicProviderCredentials
  ): LLMProvider {
    const timeoutMs = credentials.timeoutMs ?? env.providerTimeoutMs;

    switch (providerId) {
      case "groq":
        return new GroqAdapter({
          apiKey: credentials.apiKey,
          defaultModel:
            credentials.defaultModel ||
            env.groqDefaultModel ||
            "openai/gpt-oss-20b",
          timeoutMs,
        });
      case "openai":
        return new OpenAIAdapter({
          apiKey: credentials.apiKey,
          defaultModel: credentials.defaultModel || env.openaiDefaultModel,
          timeoutMs,
        });
      case "gemini":
        return new GeminiAdapter({
          apiKey: credentials.apiKey,
          defaultModel: credentials.defaultModel || env.geminiDefaultModel,
          timeoutMs,
        });
      case "anthropic":
        return new AnthropicAdapter({
          apiKey: credentials.apiKey,
          defaultModel: credentials.defaultModel || env.anthropicDefaultModel,
          timeoutMs,
        });
    }
  }
}
