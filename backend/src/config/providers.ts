import { env } from "./env.js";
import type {
  GroqProviderConfig,
  ProviderId,
  StandardProviderConfig,
} from "../types/llm.types.js";
import { ProviderConfigurationError } from "../utils/errors.js";

export const REGISTERED_PROVIDERS: readonly ProviderId[] = [
  "groq",
  "openai",
  "gemini",
  "anthropic",
];

export function isProviderConfigured(providerId: ProviderId): boolean {
  switch (providerId) {
    case "groq":
      return Boolean(env.groqApiKey && env.groqDefaultModel);
    case "openai":
      return Boolean(env.openaiApiKey);
    case "gemini":
      return Boolean(env.geminiApiKey);
    case "anthropic":
      return Boolean(env.anthropicApiKey);
  }
}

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

export function getOpenAIConfig(): StandardProviderConfig {
  if (!env.openaiApiKey) {
    throw new ProviderConfigurationError(
      "OpenAI provider is not configured: missing API key."
    );
  }

  return {
    apiKey: env.openaiApiKey,
    defaultModel: env.openaiDefaultModel,
    timeoutMs: env.providerTimeoutMs,
  };
}

export function getGeminiConfig(): StandardProviderConfig {
  if (!env.geminiApiKey) {
    throw new ProviderConfigurationError(
      "Gemini provider is not configured: missing API key."
    );
  }

  return {
    apiKey: env.geminiApiKey,
    defaultModel: env.geminiDefaultModel,
    timeoutMs: env.providerTimeoutMs,
  };
}

export function getAnthropicConfig(): StandardProviderConfig {
  if (!env.anthropicApiKey) {
    throw new ProviderConfigurationError(
      "Anthropic provider is not configured: missing API key."
    );
  }

  return {
    apiKey: env.anthropicApiKey,
    defaultModel: env.anthropicDefaultModel,
    timeoutMs: env.providerTimeoutMs,
  };
}
