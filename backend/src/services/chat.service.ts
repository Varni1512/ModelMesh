import type { BillingStatus } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
import { normalizeAllowedModels } from "../modules/api-key/api-key.service.js";
import type { ApiKeyAllowedModels } from "../modules/api-key/api-key.types.js";
import type { PricingService } from "../modules/billing/pricing.service.js";
import type { CacheService } from "../modules/cache/cache.service.js";
import {
  createExecutionConfig,
  type ExecutionConfigOverrides,
} from "../modules/execution/execution.config.js";
import {
  ExecutionOrchestrator,
  type TenantProviderResolver,
} from "../modules/execution/execution.orchestrator.js";
import type { ModelDiscoveryService } from "../modules/discovery/model-discovery.service.js";
import type { ExecutionLogger } from "../modules/execution/execution.types.js";
import type { ProviderConfigService } from "../modules/provider-config/provider-config.service.js";
import { TenantProviderClientCache } from "../modules/provider-config/tenant-provider-cache.js";
import type { ProviderRateLimiter } from "../modules/rate-limit/provider-rate-limiter.js";
import type { ManagedQuotaService } from "../modules/usage/managed-quota.service.js";
import {
  toPrismaProviderType,
  type UsageService,
} from "../modules/usage/usage.service.js";
import type {
  ChatCompletionRequest,
  ChatCompletionResponse,
  ProviderId,
} from "../types/llm.types.js";
import {
  AppError,
  ClientRateLimitError,
  ForbiddenError,
  ProviderConfigurationError,
  ProviderModelUnavailableError,
  ProviderQuotaExceededError,
  ProviderRateLimitError,
} from "../utils/errors.js";
import { ProviderFactory } from "./providers/provider-factory.js";
import type { ProviderRegistry } from "./providers/provider-registry.js";
import {
  InMemoryLatencyTracker,
  type LatencyTracker,
} from "./routing/latency-tracker.js";
import {
  InMemoryModelAvailabilityTracker,
  type ModelAvailabilityTracker,
} from "./routing/model-availability.js";
import {
  createDefaultModelCatalog,
  ModelCatalog,
} from "./routing/model.catalog.js";
import {
  InMemoryProviderHealthTracker,
  type ProviderHealthTracker,
} from "./routing/provider-health.js";
import type { RouterInterface } from "./routing/router.interface.js";
import { RoutingEngine } from "./routing/routing.engine.js";
import type { RoutingConfig, RoutingStrategy } from "./routing/routing.types.js";

export interface ChatServiceOptions {
  routingEngine?: RouterInterface;
  latencyTracker?: LatencyTracker;
  healthTracker?: ProviderHealthTracker;
  modelAvailabilityTracker?: ModelAvailabilityTracker;
  executionOrchestrator?: ExecutionOrchestrator;
  executionConfig?: ExecutionConfigOverrides;
  logger?: ExecutionLogger;
  cacheService?: CacheService;
  providerRateLimiter?: ProviderRateLimiter;
  usageService?: UsageService;
  providerConfigService?: ProviderConfigService;
  providerFactory?: ProviderFactory;
  tenantClientCache?: TenantProviderClientCache;
  pricingService?: PricingService;
  managedQuotaService?: ManagedQuotaService;
  modelDiscoveryService?: ModelDiscoveryService;
  freeBetaCaps?: {
    dailyManagedRequestCap?: number;
    monthlyManagedRequestCap?: number;
  };
}

/**
 * Core chat completion service.
 * Coordinates caching, tenant-scoped credential/routing resolution,
 * resilient execution via ExecutionOrchestrator, and non-blocking usage persistence.
 */
export class ChatService {
  private readonly routingEngine: RouterInterface;
  private readonly latencyTracker: LatencyTracker;
  private readonly healthTracker: ProviderHealthTracker;
  private readonly modelAvailabilityTracker: ModelAvailabilityTracker;
  private readonly executionOrchestrator: ExecutionOrchestrator;
  private readonly cacheService?: CacheService;
  private readonly usageService?: UsageService;
  private readonly providerConfigService?: ProviderConfigService;
  private readonly providerFactory: ProviderFactory;
  private readonly tenantClientCache: TenantProviderClientCache;
  private readonly pricingService?: PricingService;
  private readonly managedQuotaService?: ManagedQuotaService;
  private readonly modelDiscoveryService?: ModelDiscoveryService;
  private readonly dailyManagedRequestCap: number;
  private readonly monthlyManagedRequestCap: number;

  constructor(
    private readonly providerRegistry: ProviderRegistry,
    options: ChatServiceOptions = {}
  ) {
    this.latencyTracker = options.latencyTracker ?? new InMemoryLatencyTracker();
    this.healthTracker =
      options.healthTracker ?? new InMemoryProviderHealthTracker();
    this.modelAvailabilityTracker =
      options.modelAvailabilityTracker ?? new InMemoryModelAvailabilityTracker();
    this.cacheService = options.cacheService;
    this.usageService = options.usageService;
    this.providerConfigService = options.providerConfigService;
    this.providerFactory = options.providerFactory ?? new ProviderFactory();
    this.tenantClientCache =
      options.tenantClientCache ?? new TenantProviderClientCache();
    this.pricingService = options.pricingService;
    this.managedQuotaService = options.managedQuotaService;
    this.modelDiscoveryService = options.modelDiscoveryService;
    this.dailyManagedRequestCap =
      options.freeBetaCaps?.dailyManagedRequestCap ?? 0;
    this.monthlyManagedRequestCap =
      options.freeBetaCaps?.monthlyManagedRequestCap ?? 0;

    this.routingEngine =
      options.routingEngine ??
      new RoutingEngine({
        providerRegistry: this.providerRegistry,
        latencyTracker: this.latencyTracker,
        healthTracker: this.healthTracker,
        modelAvailabilityTracker: this.modelAvailabilityTracker,
      });

    const providerResolver: TenantProviderResolver | undefined = this
      .providerConfigService
      ? async (
          providerId: ProviderId,
          tenantId?: string,
          accountMode?: "BYOK" | "MANAGED" | null
        ) => {
          if (!tenantId || !this.providerConfigService || accountMode === "MANAGED") {
            return {
              adapter: this.providerRegistry.get(providerId),
              executionMode: "MANAGED",
            };
          }

          const cred =
            await this.providerConfigService.resolveExecutionCredential(
              tenantId,
              providerId
            );
          if (!cred || (accountMode === "BYOK" && cred.mode !== "BYOK")) {
            throw new ProviderConfigurationError(
              `Provider '${providerId}' has no usable BYOK credentials for this tenant.`
            );
          }

          const cacheKey = TenantProviderClientCache.buildKey({
            tenantId,
            providerId,
            mode: cred.mode,
            credentialFingerprint: cred.fingerprint,
          });

          let adapter = this.tenantClientCache.get(cacheKey);
          if (!adapter) {
            adapter = this.providerFactory.createProviderWithCredentials(
              providerId,
              {
                apiKey: cred.apiKey,
                defaultModel: cred.defaultModel,
              }
            );
            this.tenantClientCache.set(cacheKey, adapter);
          }

          return {
            adapter,
            executionMode: cred.mode,
          };
        }
      : undefined;

    this.executionOrchestrator =
      options.executionOrchestrator ??
      new ExecutionOrchestrator({
        providerRegistry: this.providerRegistry,
        healthTracker: this.healthTracker,
        latencyTracker: this.latencyTracker,
        modelAvailabilityTracker: this.modelAvailabilityTracker,
        providerRateLimiter: options.providerRateLimiter,
        providerResolver,
        config: createExecutionConfig(options.executionConfig),
        logger: options.logger,
      });
  }

  public async createCompletion(
    request: ChatCompletionRequest
  ): Promise<ChatCompletionResponse> {
    const requestId = request.requestId ?? uuidv4();
    const startTime = performance.now();

    let effectiveRequest = {
      ...request,
      provider: request.provider ?? "auto",
      model:
        request.model ??
        ((request.provider ?? "auto") === "auto" ? "auto" : "default"),
    };
    let permittedModels: ApiKeyAllowedModels | null | undefined = undefined;

    if (request.allowedModels !== undefined) {
      permittedModels = normalizeAllowedModels(request.allowedModels);
      if (!permittedModels) {
        throw new ForbiddenError(
          "API key has no permitted providers or models configured."
        );
      }

      if (effectiveRequest.provider !== "auto") {
        const providerKey = effectiveRequest.provider
          .trim()
          .toLowerCase() as keyof ApiKeyAllowedModels;
        const allowedForProvider = permittedModels[providerKey];

        if (!allowedForProvider || allowedForProvider.length === 0) {
          throw new ForbiddenError(
            `API key is not authorized for provider '${effectiveRequest.provider}'.`
          );
        }

        if (
          effectiveRequest.model &&
          effectiveRequest.model !== "default" &&
          effectiveRequest.model !== "auto"
        ) {
          if (
            !allowedForProvider.includes("*") &&
            !allowedForProvider.includes(effectiveRequest.model)
          ) {
            throw new ForbiddenError(
              `API key is not authorized for model '${effectiveRequest.model}' on provider '${effectiveRequest.provider}'.`
            );
          }
        } else if (allowedForProvider.includes("*")) {
          effectiveRequest = {
            ...effectiveRequest,
            model: "auto",
          };
        } else if (effectiveRequest.model === "default" || !request.model) {
          effectiveRequest = {
            ...effectiveRequest,
            model: allowedForProvider[0],
          };
        }
      }
    }

    if (this.cacheService) {
      const cached = await this.cacheService.get(effectiveRequest);
      if (cached) {
        const cachedMode =
          effectiveRequest.accountMode ?? cached.routing?.executionMode ?? "MANAGED";
        if (
          cachedMode === "MANAGED" &&
          this.managedQuotaService &&
          effectiveRequest.tenantId
        ) {
          await this.managedQuotaService.tryAcquireSlot(effectiveRequest.tenantId);
        }

        const latencyMs = Math.max(0, Math.round(performance.now() - startTime));
        await this.persistUsage({
          request: effectiveRequest,
          requestId,
          provider: cached.provider,
          model: cached.model,
          strategy: cached.routing?.strategy ?? "explicit",
          executionMode: cachedMode,
          inputTokens: cached.usage?.promptTokens ?? 0,
          outputTokens: cached.usage?.completionTokens ?? 0,
          totalTokens: cached.usage?.totalTokens ?? 0,
          estimatedCost: String(cached.routing?.estimatedCost?.amount ?? "0"),
          latencyMs,
          cacheHit: true,
          fallbackUsed: false,
          attemptCount: 1,
          status: "SUCCESS",
          billingStatus: "FREE_CACHE_HIT",
          billableAmountMicroUsd: 0n,
        });

        return {
          ...cached,
          cache: {
            hit: true,
            keyVersion: this.cacheService.getKeyVersion(),
            ttlSeconds: this.cacheService.getTtlSeconds(),
          },
        };
      }
    }

    const configuredDefaultStrategy =
      effectiveRequest.defaultRoutingStrategy &&
      effectiveRequest.defaultRoutingStrategy !== "explicit"
        ? effectiveRequest.defaultRoutingStrategy
        : "balanced";

    const strategy: RoutingStrategy =
      effectiveRequest.routingStrategy ??
      effectiveRequest.routing?.strategy ??
      (effectiveRequest.provider === "auto" || effectiveRequest.model === "auto"
        ? configuredDefaultStrategy
        : "explicit");

    const routingConfig: RoutingConfig = {
      ...effectiveRequest.routing,
      strategy,
    };

    let usableProviders: ProviderId[] | undefined;
    let usableMap: Map<ProviderId, "BYOK" | "MANAGED"> | undefined;
    if (effectiveRequest.accountMode === "MANAGED") {
      const managedAllowed: ProviderId[] = ["groq", "gemini"];
      usableProviders = managedAllowed.filter((p) =>
        this.providerRegistry.isAvailable(p)
      );
      usableMap = new Map(usableProviders.map((p) => [p, "MANAGED"]));
    } else if (this.providerConfigService && effectiveRequest.tenantId) {
      usableMap =
        await this.providerConfigService.getUsableProvidersForTenant(
          effectiveRequest.tenantId
        );
      if (effectiveRequest.accountMode === "BYOK") {
        for (const [k, v] of usableMap.entries()) {
          if (v !== "BYOK") {
            usableMap.delete(k);
          }
        }
      }
      usableProviders = Array.from(usableMap.keys());
    }

    if (permittedModels) {
      const permittedProviders = Object.keys(permittedModels) as ProviderId[];
      usableProviders = usableProviders
        ? usableProviders.filter((p) => permittedProviders.includes(p))
        : permittedProviders.filter((p) =>
            this.providerRegistry.isAvailable(p)
          );

      if (usableProviders.length === 0) {
        throw new ForbiddenError(
          "API key has no authorized operational providers available."
        );
      }
    }

    let modelCatalogOverride: ModelCatalog | undefined;
    if (this.modelDiscoveryService) {
      const discoveryMode =
        effectiveRequest.accountMode === "BYOK" ? "BYOK" : "MANAGED";
      const discoveryProviders = usableProviders ?? (["groq", "gemini", "openai", "anthropic"] as ProviderId[]).filter((p) => this.providerRegistry.isAvailable(p));
      const { models: discovered } =
        await this.modelDiscoveryService.getDiscoveredCatalog({
          mode: discoveryMode,
          tenantId: effectiveRequest.tenantId,
          providers: discoveryProviders,
          refreshIfStale: true,
        });

      if (discovered.length > 0) {
        const dynamicCatalog = createDefaultModelCatalog();
        const unavailableDiscovered = new Set<string>();
        for (const dm of discovered) {
          if (!dm.eligible) {
            unavailableDiscovered.add(`${dm.provider}:${dm.modelId}`);
            continue;
          }
          const existing = dynamicCatalog.findModel(dm.provider, dm.modelId);
          dynamicCatalog.registerModel({
            providerId: dm.provider,
            modelId: dm.modelId,
            displayName: dm.displayName,
            inputPricePerMillionTokens:
              dm.inputPricePerMillion ??
              existing?.inputPricePerMillionTokens ??
              0.2,
            outputPricePerMillionTokens:
              dm.outputPricePerMillion ??
              existing?.outputPricePerMillionTokens ??
              0.8,
            maxContextWindow: dm.contextWindow,
            maxOutputTokens: dm.maxOutputTokens,
            capabilities: dm.capabilities,
            operational: true,
            initialLatencyEstimateMs:
              existing?.initialLatencyEstimateMs ?? 500,
          });
        }
        // Mark any static entries that were explicitly discovered as ineligible (disabled/deprecated/etc.) non-operational
        for (const entry of dynamicCatalog.listAll()) {
          if (unavailableDiscovered.has(`${entry.providerId}:${entry.modelId}`)) {
            dynamicCatalog.registerModel({ ...entry, operational: false });
          }
        }
        modelCatalogOverride = dynamicCatalog;
      }
    }

    const routingRequest = {
      provider: effectiveRequest.provider,
      model: effectiveRequest.model,
      messages: effectiveRequest.messages,
      maxTokens: effectiveRequest.maxTokens,
      routingConfig,
      ...(usableProviders ? { usableProviders } : {}),
      ...(modelCatalogOverride ? { modelCatalogOverride } : {}),
    };

    let candidates = this.routingEngine.selectRankedCandidates
      ? this.routingEngine.selectRankedCandidates(routingRequest)
      : [this.routingEngine.selectRoute(routingRequest)];

    if (permittedModels) {
      candidates = candidates.filter((c) => {
        const allowed = permittedModels?.[c.provider as keyof ApiKeyAllowedModels];
        return (
          Array.isArray(allowed) &&
          (allowed.includes("*") || allowed.includes(c.model))
        );
      });
      if (candidates.length === 0) {
        throw new ForbiddenError(
          "API key is not authorized for any eligible model."
        );
      }
    }

    // For Managed automatic routing, exclude models known to be unavailable on the provider account
    if (
      effectiveRequest.accountMode === "MANAGED" &&
      effectiveRequest.provider === "auto" &&
      this.modelAvailabilityTracker.getLiveAvailableModels
    ) {
      const uniqueProviders = Array.from(new Set(candidates.map((c) => c.provider)));
      const liveSets = new Map<ProviderId, Set<string> | null>();
      await Promise.all(
        uniqueProviders.map(async (p) => {
          const live = await this.modelAvailabilityTracker.getLiveAvailableModels!(p);
          liveSets.set(p, live);
        })
      );

      const liveFiltered = candidates.filter((c) => {
        if (!this.modelAvailabilityTracker.isModelAvailable(c.provider, c.model)) {
          return false;
        }
        const live = liveSets.get(c.provider);
        return live ? live.has(c.model) : true;
      });

      if (liveFiltered.length > 0) {
        candidates = liveFiltered;
      }
    }

    const primaryCandidate = candidates[0];
    const primaryMode =
      effectiveRequest.accountMode ??
      usableMap?.get(primaryCandidate.provider) ??
      "MANAGED";

    // Enforce Free Beta cost-protection caps on managed requests (BYOK is exempt)
    if (
      primaryMode === "MANAGED" &&
      effectiveRequest.tenantId &&
      this.usageService?.countManagedRequestsSince
    ) {
      if (this.dailyManagedRequestCap > 0) {
        const dayStart = new Date();
        dayStart.setUTCHours(0, 0, 0, 0);
        const dailyCount = await this.usageService.countManagedRequestsSince(
          effectiveRequest.tenantId,
          dayStart
        );
        if (dailyCount >= this.dailyManagedRequestCap) {
          throw new ClientRateLimitError(
            "Free Beta daily managed usage cap reached."
          );
        }
      }
      if (this.monthlyManagedRequestCap > 0) {
        const monthStart = new Date();
        monthStart.setUTCDate(1);
        monthStart.setUTCHours(0, 0, 0, 0);
        const monthlyCount = await this.usageService.countManagedRequestsSince(
          effectiveRequest.tenantId,
          monthStart
        );
        if (monthlyCount >= this.monthlyManagedRequestCap) {
          throw new ClientRateLimitError(
            "Free Beta monthly managed usage cap reached."
          );
        }
      }
    }

    let managedQuotaAcquired = false;
    if (
      primaryMode === "MANAGED" &&
      this.managedQuotaService &&
      effectiveRequest.tenantId
    ) {
      await this.managedQuotaService.tryAcquireSlot(effectiveRequest.tenantId);
      managedQuotaAcquired = true;
    }

    try {
      const response = await this.executionOrchestrator.execute({
        candidates,
        request: effectiveRequest,
        correlationId: requestId,
      });

      const executionMode = response.routing?.executionMode ?? "MANAGED";
      if (this.modelDiscoveryService) {
        void this.modelDiscoveryService
          .recordModelOutcome({
            mode: executionMode,
            tenantId: effectiveRequest.tenantId,
            provider: response.provider,
            modelId: response.model,
            availabilityStatus: "AVAILABLE",
          })
          .catch(() => undefined);
      }
      const billingStatus: BillingStatus =
        executionMode === "MANAGED" ? "FREE_BETA" : "NOT_APPLICABLE";
      let pricingVersion: string | null = null;
      let estimatedCost = String(response.routing?.estimatedCost?.amount ?? "0");

      if (this.pricingService && response.usage) {
        try {
          const charge = await this.pricingService.calculateCharge({
            provider: toPrismaProviderType(response.provider),
            model: response.model,
            inputTokens: response.usage.promptTokens,
            outputTokens: response.usage.completionTokens,
          });
          pricingVersion = charge.pricing.version;
          estimatedCost = (Number(charge.amountMicroUsd) / 1_000_000).toFixed(8);
        } catch {
          // Non-blocking internal cost analytics
        }
      }

      await this.persistUsage({
        request,
        requestId,
        provider: response.provider,
        model: response.model,
        strategy: response.routing?.strategy ?? strategy,
        executionMode,
        inputTokens: response.usage?.promptTokens ?? 0,
        outputTokens: response.usage?.completionTokens ?? 0,
        totalTokens: response.usage?.totalTokens ?? 0,
        estimatedCost,
        pricingVersion,
        billableAmountMicroUsd: 0n,
        currency: "USD",
        billingStatus,
        walletTransactionId: null,
        latencyMs: response.routing?.totalLatencyMs ?? response.latencyMs,
        cacheHit: false,
        fallbackUsed: response.routing?.fallbackUsed ?? false,
        attemptCount: response.routing?.attemptCount ?? 1,
        status: "SUCCESS",
      });

      if (this.cacheService) {
        await this.cacheService.set(effectiveRequest, response);
        return {
          ...response,
          cache: {
            hit: false,
            keyVersion: this.cacheService.getKeyVersion(),
            ...(request.cache?.bypass ? { bypassed: true } : {}),
          },
        };
      }

      return response;
    } catch (error) {
      if (
        managedQuotaAcquired &&
        this.managedQuotaService &&
        effectiveRequest.tenantId
      ) {
        await this.managedQuotaService
          .releaseSlot(effectiveRequest.tenantId)
          .catch(() => undefined);
      }

      const latencyMs = Math.max(0, Math.round(performance.now() - startTime));
      const primary = candidates[0];
      const errorCode =
        error instanceof AppError ? error.code : "INTERNAL_ERROR";

      if (this.modelDiscoveryService) {
        const failureMode =
          effectiveRequest.accountMode === "BYOK" ? "BYOK" : "MANAGED";
        const status =
          error instanceof ProviderModelUnavailableError
            ? "UNAVAILABLE"
            : error instanceof ProviderQuotaExceededError
            ? "QUOTA_EXHAUSTED"
            : error instanceof ProviderRateLimitError
            ? "RATE_LIMITED"
            : undefined;
        if (status) {
          void this.modelDiscoveryService
            .recordModelOutcome({
              mode: failureMode,
              tenantId: effectiveRequest.tenantId,
              provider: primary.provider,
              modelId: primary.model,
              availabilityStatus: status,
              errorCode,
              errorMessage: error instanceof Error ? error.message : undefined,
              cooldownMs: status === "RATE_LIMITED" ? 60_000 : undefined,
            })
            .catch(() => undefined);
        }
      }

      await this.persistUsage({
        request,
        requestId,
        provider: primary.provider,
        model: primary.model,
        strategy: primary.strategy,
        executionMode: usableMap?.get(primary.provider) ?? "MANAGED",
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedCost: "0",
        billingStatus: "NOT_APPLICABLE",
        billableAmountMicroUsd: 0n,
        latencyMs,
        cacheHit: false,
        fallbackUsed: false,
        attemptCount: 1,
        status: "FAILED",
        errorCode,
      });

      throw error;
    }
  }

  private async persistUsage(params: {
    request: ChatCompletionRequest;
    requestId: string;
    provider: string;
    model: string;
    strategy: string;
    executionMode: "BYOK" | "MANAGED";
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    estimatedCost: string;
    pricingVersion?: string | null;
    billableAmountMicroUsd?: bigint;
    currency?: string;
    billingStatus?: BillingStatus;
    walletTransactionId?: string | null;
    latencyMs: number;
    cacheHit: boolean;
    fallbackUsed: boolean;
    attemptCount: number;
    status: "SUCCESS" | "FAILED";
    errorCode?: string;
  }): Promise<void> {
    if (!this.usageService) {
      return;
    }

    const tenantId = params.request.tenantId;
    if (!tenantId) {
      return;
    }

    await this.usageService.recordUsageSafely({
      tenantId,
      apiKeyId: params.request.apiKeyId ?? null,
      provider: toPrismaProviderType(params.provider),
      model: params.model,
      routingStrategy: params.strategy,
      executionMode: params.executionMode,
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      totalTokens: params.totalTokens,
      estimatedCost: params.estimatedCost,
      pricingVersion: params.pricingVersion ?? null,
      billableAmountMicroUsd: params.billableAmountMicroUsd ?? 0n,
      currency: params.currency ?? "USD",
      billingStatus: params.billingStatus ?? "NOT_APPLICABLE",
      walletTransactionId: params.walletTransactionId ?? null,
      latencyMs: params.latencyMs,
      cacheHit: params.cacheHit,
      fallbackUsed: params.fallbackUsed,
      attemptCount: params.attemptCount,
      status: params.status,
      errorCode: params.errorCode ?? null,
      requestId: params.requestId,
    });
  }
}
