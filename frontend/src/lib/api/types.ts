export type UserRole = "OWNER" | "ADMIN" | "DEVELOPER" | "VIEWER";
export type ProviderType = "GROQ" | "OPENAI" | "GEMINI" | "ANTHROPIC";
export type ProviderId = "groq" | "openai" | "gemini" | "anthropic" | "auto";
export type RoutingStrategy =
  | "balanced"
  | "cost_optimized"
  | "latency_optimized"
  | "availability_optimized"
  | "explicit";

export interface UserDto {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: UserRole;
  status: string;
  createdAt: string;
  updatedAt?: string;
}

export type AccountMode = "BYOK" | "MANAGED";

export interface TenantDto {
  id: string;
  name: string;
  slug: string;
  status?: string;
  accountMode: AccountMode | null;
  createdAt?: string;
}

export interface AuthResponseData {
  accessToken: string;
  refreshToken?: string;
  user: UserDto;
  tenant: TenantDto;
}

export type ApiKeyAllowedModels = Partial<
  Record<"groq" | "gemini" | "openai" | "anthropic", string[]>
>;

export type RoutingStrategyType =
  | "balanced"
  | "cost_optimized"
  | "latency_optimized"
  | "availability_optimized"
  | "explicit";

export interface ApiKeyDto {
  id: string;
  tenantId: string;
  name: string;
  keyPrefix: string;
  allowedModels?: ApiKeyAllowedModels | null;
  defaultRoutingStrategy?: RoutingStrategyType;
  status?: "ACTIVE" | "REVOKED" | "EXPIRED";
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CatalogModelDto {
  modelId: string;
  displayName: string;
  maxContextWindow: number;
  maxOutputTokens: number;
  capabilities: string[];
}

export interface CatalogProviderDto {
  provider: "groq" | "gemini" | "openai" | "anthropic";
  displayName: string;
  operational: boolean;
  availableInManaged: boolean;
  hasCredentials: boolean;
  credentialStatus: string;
  status: string;
  models: CatalogModelDto[];
}

export interface ProviderCatalogDto {
  accountMode: AccountMode | null;
  providers: CatalogProviderDto[];
}

export type ModelAvailabilityStatus =
  | "AVAILABLE"
  | "RATE_LIMITED"
  | "QUOTA_EXHAUSTED"
  | "UNAVAILABLE"
  | "DEPRECATED"
  | "UNKNOWN";

export type FreeTierStatus = "CONFIRMED" | "NOT_CONFIRMED" | "PAID" | "UNKNOWN";

export interface DiscoveredModelDto {
  id?: string;
  scopeKey: string;
  provider: "groq" | "gemini" | "openai" | "anthropic";
  modelId: string;
  displayName: string;
  capabilities: string[];
  contextWindow: number;
  maxOutputTokens: number;
  supportsStreaming: boolean;
  supportsToolCalling: boolean;
  lifecycleStatus: string;
  availabilityStatus: ModelAvailabilityStatus;
  freeTierStatus: FreeTierStatus;
  disabled: boolean;
  preferenceScore: number;
  eligible: boolean;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  discoveredAt: string;
  cooldownUntil: string | null;
}

export interface DiscoverySyncStateDto {
  provider: "groq" | "gemini" | "openai" | "anthropic";
  lastAttemptAt: string;
  lastSuccessAt: string | null;
  freshnessStatus: "FRESH" | "STALE" | "FAILED" | "UNSYNCED";
  modelCount: number;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
}

export interface ManagedQuotaDto {
  limit: number;
  used: number;
  remaining: number;
  windowHours: number;
  resetsAt: string;
}

export interface CreateApiKeyResponse {
  apiKey: ApiKeyDto;
  plaintextKey: string;
}

export interface ProviderConfigDto {
  id: string;
  tenantId: string;
  provider: ProviderType;
  mode: "BYOK" | "MANAGED";
  hasCredentials: boolean;
  encryptionVersion: string | null;
  credentialStatus:
    | "NOT_CONFIGURED"
    | "PENDING_VALIDATION"
    | "VALID"
    | "INVALID"
    | "QUOTA_EXHAUSTED"
    | "TEMPORARILY_UNAVAILABLE"
    | "DISABLED";
  status: "ACTIVE" | "INACTIVE" | "REVOKED";
  defaultModel: string | null;
  lastValidatedAt: string | null;
  lastUsedAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UsageRecordDto {
  id: string;
  tenantId: string;
  apiKeyId: string | null;
  provider: ProviderType;
  model: string;
  routingStrategy: string;
  executionMode: "BYOK" | "MANAGED";
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
  estimatedCost: string;
  pricingVersion: string | null;
  billableAmountMicroUsd: string;
  billableAmountUsd?: string;
  currency: string;
  billingStatus: string;
  latencyMs: number;
  cacheHit: boolean;
  fallbackUsed: boolean;
  attemptCount: number;
  status: "SUCCESS" | "FAILED";
  errorCode: string | null;
  requestId: string;
  createdAt: string;
}

export interface UsageSummaryDto {
  tenantId: string;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  cacheHits: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalEstimatedCost: string;
  totalBillableAmountMicroUsd: string;
  totalBillableAmountUsd: string;
}

export interface PricingDto {
  id: string;
  provider: ProviderType;
  model: string;
  inputPricePerMillionMicroUsd: string;
  outputPricePerMillionMicroUsd: string;
  cachedInputPricePerMillionMicroUsd: string;
  currency: string;
  version: string;
  effectiveFrom: string;
  isActive: boolean;
}

export interface PlanDto {
  id: string;
  code: string;
  name: string;
  monthlyPriceMicroUsd: string;
  monthlyPriceUsd: string;
  includedCreditsMicroUsd: string;
  includedCreditsUsd: string;
  requestsPerMinute: number;
  features: Record<string, unknown>;
  isActive: boolean;
}

export interface FreeBetaWalletDto {
  tenantId: string;
  mode: "FREE_BETA";
  billingEnabled: boolean;
  paymentRequired: boolean;
  balanceMicroUsd: string;
  balanceUsd: string;
  currency: string;
  message: string;
}

export interface FreeBetaSubscriptionDto {
  tenantId: string;
  mode: "FREE_BETA";
  planCode: string;
  planName: string;
  status: string;
  paymentRequired: boolean;
}

export interface HealthResponse {
  success: boolean;
  message: string;
  services: {
    api: { status: string };
    postgres: { status: string };
    redis: { status: string; mode?: string };
  };
}

export interface ChatCompletionRequestDto {
  provider?: string;
  model?: string;
  routingStrategy?: RoutingStrategy;
  messages: Array<{
    role: "system" | "user" | "assistant";
    content: string;
  }>;
  temperature?: number;
  maxTokens?: number;
}

export interface ChatCompletionResponseDto {
  provider: string;
  model: string;
  content: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  latencyMs: number;
  routing?: {
    strategy: RoutingStrategy;
    provider: string;
    model: string;
    originalProvider: string;
    originalModel: string;
    executionMode: "BYOK" | "MANAGED";
    fallbackUsed: boolean;
    attemptCount: number;
    retryCount: number;
    attemptedProviders: string[];
    attemptedModels: string[];
    totalLatencyMs: number;
    estimatedCost?: {
      amount: number;
      currency: string;
    };
    selectionReason?: string;
  };
  cache?: {
    hit: boolean;
    keyVersion: string;
    ttlSeconds?: number;
    bypassed?: boolean;
  };
}
