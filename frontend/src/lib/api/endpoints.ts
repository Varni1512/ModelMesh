import { API_BASE_URL, apiFetch } from "@/lib/api-client";
import type {
  AccountMode,
  ApiKeyAllowedModels,
  ApiKeyDto,
  AuthResponseData,
  ChatCompletionRequestDto,
  ChatCompletionResponseDto,
  CreateApiKeyResponse,
  DiscoveredModelDto,
  DiscoverySyncStateDto,
  FreeBetaSubscriptionDto,
  FreeBetaWalletDto,
  HealthResponse,
  ManagedQuotaDto,
  PlanDto,
  PricingDto,
  ProviderCatalogDto,
  ProviderConfigDto,
  ProviderType,
  TenantDto,
  UsageRecordDto,
  UsageSummaryDto,
  UserDto,
} from "@/lib/api/types";

export const authApi = {
  login: (payload: { email: string; password: string; tenantSlug?: string }) =>
    apiFetch<AuthResponseData>("/auth/login", {
      method: "POST",
      skipAuth: true,
      body: JSON.stringify(payload),
    }),

  register: (payload: {
    tenantName: string;
    tenantSlug: string;
    name: string;
    email: string;
    password: string;
  }) =>
    apiFetch<AuthResponseData>("/auth/register", {
      method: "POST",
      skipAuth: true,
      body: JSON.stringify(payload),
    }),

  logout: () =>
    apiFetch<{ message?: string }>("/auth/logout", {
      method: "POST",
      skipAuthRefresh: true,
    }),

  me: () => apiFetch<{ user: UserDto; tenant?: TenantDto | null }>("/auth/me"),

  setMode: (mode: AccountMode) =>
    apiFetch<{ tenant: TenantDto }>("/auth/mode", {
      method: "PUT",
      body: JSON.stringify({ mode }),
    }),
};

export const keysApi = {
  list: () => apiFetch<{ keys: ApiKeyDto[] }>("/keys"),

  create: (payload: {
    name: string;
    environment?: "live" | "dev";
    allowedModels?: ApiKeyAllowedModels;
    defaultRoutingStrategy?: import("./types").RoutingStrategyType;
    expiresAt?: string | null;
  }) =>
    apiFetch<CreateApiKeyResponse>("/keys", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  update: (
    id: string,
    payload: {
      name?: string;
      allowedModels?: ApiKeyAllowedModels;
      defaultRoutingStrategy?: import("./types").RoutingStrategyType;
    }
  ) =>
    apiFetch<{ apiKey: ApiKeyDto }>(`/keys/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  rename: (id: string, name: string) =>
    apiFetch<{ apiKey: ApiKeyDto }>(`/keys/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),

  rotate: (id: string) =>
    apiFetch<CreateApiKeyResponse>(`/keys/${id}/rotate`, {
      method: "POST",
    }),

  revoke: (id: string) =>
    apiFetch<{ apiKey: ApiKeyDto }>(`/keys/${id}`, {
      method: "DELETE",
    }),

  deletePermanently: (id: string) =>
    apiFetch<{ deleted: boolean; apiKey: ApiKeyDto }>(`/keys/${id}/permanent`, {
      method: "DELETE",
    }),
};

export const providersApi = {
  getCatalog: () => apiFetch<ProviderCatalogDto>("/providers/catalog"),

  list: () => apiFetch<{ providers: ProviderConfigDto[] }>("/providers"),

  setCredentials: (
    provider: ProviderType,
    payload: { apiKey: string; defaultModel?: string | null }
  ) =>
    apiFetch<{ provider: ProviderConfigDto }>(
      `/providers/${provider.toLowerCase()}/credentials`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),

  rotateCredentials: (
    provider: ProviderType,
    payload: { apiKey: string; defaultModel?: string | null }
  ) =>
    apiFetch<{ provider: ProviderConfigDto }>(
      `/providers/${provider.toLowerCase()}/credentials/rotate`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),

  validateCredentials: (provider: ProviderType) =>
    apiFetch<{ provider: ProviderConfigDto }>(
      `/providers/${provider.toLowerCase()}/validate`,
      {
        method: "POST",
      }
    ),

  updateConfig: (
    provider: ProviderType,
    payload: {
      mode?: "BYOK" | "MANAGED";
      status?: "ACTIVE" | "INACTIVE";
      defaultModel?: string | null;
    }
  ) =>
    apiFetch<{ provider: ProviderConfigDto }>(
      `/providers/${provider.toLowerCase()}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    ),

  deleteCredentials: (provider: ProviderType) =>
    apiFetch<{ provider: ProviderConfigDto }>(
      `/providers/${provider.toLowerCase()}/credentials`,
      {
        method: "DELETE",
      }
    ),

  getDiscovered: () =>
    apiFetch<{
      mode: AccountMode;
      models: DiscoveredModelDto[];
      syncStates: DiscoverySyncStateDto[];
    }>("/providers/discovered"),

  refreshDiscovery: (provider: "groq" | "gemini" | "openai" | "anthropic") =>
    apiFetch<{
      mode: AccountMode;
      provider: string;
      models: DiscoveredModelDto[];
      syncStates: DiscoverySyncStateDto[];
    }>(`/providers/${provider}/discover`, {
      method: "POST",
    }),

  updateDiscoveredModel: (
    provider: "groq" | "gemini" | "openai" | "anthropic",
    modelId: string,
    payload: { disabled?: boolean; preferenceScore?: number }
  ) =>
    apiFetch<{ updated: boolean }>(
      `/providers/${provider}/models/${encodeURIComponent(modelId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    ),
};

export const billingApi = {
  getWallet: () => apiFetch<{ wallet: FreeBetaWalletDto }>("/billing/wallet"),

  getSubscription: () =>
    apiFetch<{ subscription: FreeBetaSubscriptionDto }>("/billing/subscription"),

  getPlans: () =>
    apiFetch<{ plans: PlanDto[] }>("/billing/plans", { skipAuth: true }),

  getPricing: () =>
    apiFetch<{ pricing: PricingDto[] }>("/billing/pricing", { skipAuth: true }),

  getUsage: (params?: { provider?: ProviderType; model?: string; limit?: number }) => {
    const query = new URLSearchParams();
    if (params?.provider) query.set("provider", params.provider);
    if (params?.model) query.set("model", params.model);
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString();
    return apiFetch<{ records: UsageRecordDto[] }>(
      `/billing/usage${qs ? `?${qs}` : ""}`
    );
  },

  getSummary: () => apiFetch<{ summary: UsageSummaryDto | null }>("/billing/summary"),

  getQuota: () => apiFetch<{ quota: ManagedQuotaDto }>("/billing/quota"),
};

export const chatApi = {
  complete: (apiKey: string, payload: ChatCompletionRequestDto) =>
    apiFetch<ChatCompletionResponseDto>("/chat/completions", {
      method: "POST",
      bearerToken: apiKey,
      skipAuthRefresh: true,
      body: JSON.stringify(payload),
    }),
};

export const healthApi = {
  check: async (): Promise<HealthResponse> => {
    const res = await fetch(`${API_BASE_URL}/health`, {
      credentials: "include",
    });
    return (await res.json()) as HealthResponse;
  },
};
