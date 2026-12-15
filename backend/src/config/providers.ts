import { env } from "./env.js";
import type { GroqProviderConfig, ProviderId } from "../types/llm.types.js";
import { ProviderConfigurationError } from "../utils/errors.js";

export const REGISTERED_PROVIDERS: readonly ProviderId[] = ["groq"];
export const PLANNED_PROVIDERS: readonly ProviderId[] = ["openai", "gemini"];

export function getGroqConfig(): GroqProviderConfig {
  if (!env.groqApiKey) {
    throw new ProviderConfigurationError(
      "Groq provider is not configured: missing API key."
    );
  }

  if (!env.groqDefaultModel) {
    throw new ProviderConfigurationError(
      "Groq provider is not configured: missing default model."
    );
  }

  return {
    apiKey: env.groqApiKey,
    defaultModel: env.groqDefaultModel,
    timeoutMs: env.providerTimeoutMs,
  };
}
