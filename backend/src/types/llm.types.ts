import type { ApiKeyAllowedModels } from "../modules/api-key/api-key.types.js";
import type { CacheMetadata } from "../modules/cache/cache.types.js";
import type {
  RoutingConfig,
  RoutingMetadata,
  RoutingStrategy,
} from "../services/routing/routing.types.js";

export type ProviderId = "groq" | "openai" | "gemini" | "anthropic";

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatCompletionRequest {
  provider?: string;
  model?: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  routingStrategy?: RoutingStrategy;
  defaultRoutingStrategy?: RoutingStrategy;
  routing?: Partial<RoutingConfig>;
  clientId?: string;
  tenantId?: string;
  apiKeyId?: string;
  accountMode?: "BYOK" | "MANAGED" | null;
  allowedModels?: ApiKeyAllowedModels | null;
  requestId?: string;
  stream?: boolean;
  cache?: {
    bypass?: boolean;
  };
}

export interface ProviderCompletionRequest {
  model?: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface ChatCompletionResponse {
  provider: ProviderId;
  model: string;
  content: string;
  usage: TokenUsage;
  latencyMs: number;
  routing?: RoutingMetadata;
  cache?: CacheMetadata;
}

export interface GroqProviderConfig {
  apiKey: string;
  defaultModel: string;
  timeoutMs: number;
}

export interface StandardProviderConfig {
  apiKey: string;
  defaultModel: string;
  timeoutMs: number;
}
