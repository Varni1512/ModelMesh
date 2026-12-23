export type AllowedProviderKey = "groq" | "gemini" | "openai" | "anthropic";

export type ApiKeyAllowedModels = Partial<Record<AllowedProviderKey, string[]>>;

export type ApiKeyRoutingStrategy =
  | "balanced"
  | "cost_optimized"
  | "latency_optimized"
  | "availability_optimized"
  | "explicit";

export type ApiKeyMode = "BYOK" | "MANAGED";

export interface ApiKeyRecord {
  id: string;
  tenantId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  allowedModels?: unknown;
  defaultRoutingStrategy?: string;
  mode?: ApiKeyMode;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface ApiKeyMetadata {
  id: string;
  tenantId: string;
  name: string;
  keyPrefix: string;
  allowedModels: ApiKeyAllowedModels | null;
  defaultRoutingStrategy: ApiKeyRoutingStrategy;
  mode: ApiKeyMode;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface CreateApiKeyInput {
  tenantId: string;
  name: string;
  environment?: "live" | "dev";
  allowedModels?: ApiKeyAllowedModels | null;
  defaultRoutingStrategy?: ApiKeyRoutingStrategy;
  mode?: ApiKeyMode;
  expiresAt?: Date | null;
}

export interface CreateApiKeyResult {
  apiKey: ApiKeyMetadata;
  /** Shown once upon creation; never persisted in plaintext. */
  plaintextKey: string;
}
