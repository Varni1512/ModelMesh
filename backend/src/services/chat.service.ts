import type { BillingStatus } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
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
import type { ExecutionLogger } from "../modules/execution/execution.types.js";
import type { ProviderConfigService } from "../modules/provider-config/provider-config.service.js";
import { TenantProviderClientCache } from "../modules/provider-config/tenant-provider-cache.js";
import type { ProviderRateLimiter } from "../modules/rate-limit/provider-rate-limiter.js";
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
  ProviderConfigurationError,
} from "../utils/errors.js";
import { ProviderFactory } from "./providers/provider-factory.js";
import type { ProviderRegistry } from "./providers/provider-registry.js";
import {
  InMemoryLatencyTracker,
  type LatencyTracker,
} from "./routing/latency-tracker.js";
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
  private readonly executionOrchestrator: ExecutionOrchestrator;
  private readonly cacheService?: CacheService;
  private readonly usageService?: UsageService;
  private readonly providerConfigService?: ProviderConfigService;
  private readonly providerFactory: ProviderFactory;
  private readonly tenantClientCache: TenantProviderClientCache;
  private readonly pricingService?: PricingService;
  private readonly dailyManagedRequestCap: number;
  private readonly monthlyManagedRequestCap: number;

  constructor(
    private readonly providerRegistry: ProviderRegistry,
    options: ChatServiceOptions = {}
  ) {
    this.latencyTracker = options.latencyTracker ?? new InMemoryLatencyTracker();
    this.healthTracker =
      options.healthTracker ?? new InMemoryProviderHealthTracker();
    this.cacheService = options.cacheService;
    this.usageService = options.usageService;
    this.providerConfigService = options.providerConfigService;
    this.providerFactory = options.providerFactory ?? new ProviderFactory();
    this.tenantClientCache =
      options.tenantClientCache ?? new TenantProviderClientCache();
    this.pricingService = options.pricingService;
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
      });

    const providerResolver: TenantProviderResolver | undefined = this
      .providerConfigService
      ? async (providerId: ProviderId, tenantId?: string) => {
          if (!tenantId || !this.providerConfigService) {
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
          if (!cred) {
            throw new ProviderConfigurationError(
              `Provider '${providerId}' has no usable credentials for this tenant.`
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

    if (this.cacheService) {
      const cached = await this.cacheService.get(request);
      if (cached) {
        const latencyMs = Math.max(0, Math.round(performance.now() - startTime));
        await this.persistUsage({
          request,
          requestId,
          provider: cached.provider,
          model: cached.model,
          strategy: cached.routing?.strategy ?? "explicit",
          executionMode: cached.routing?.executionMode ?? "MANAGED",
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

    const strategy: RoutingStrategy =
      request.routingStrategy ??
      request.routing?.strategy ??
      (request.provider === "auto" ? "balanced" : "explicit");

    const routingConfig: RoutingConfig = {
      ...request.routing,
      strategy,
    };

    let usableProviders: ProviderId[] | undefined;
    let usableMap: Map<ProviderId, "BYOK" | "MANAGED"> | undefined;
    if (this.providerConfigService && request.tenantId) {
      usableMap =
        await this.providerConfigService.getUsableProvidersForTenant(
          request.tenantId
        );
      usableProviders = Array.from(usableMap.keys());
    }

    const routingRequest = {
      provider: request.provider,
      model: request.model,
      messages: request.messages,
      maxTokens: request.maxTokens,
      routingConfig,
      ...(usableProviders ? { usableProviders } : {}),
    };

    const candidates = this.routingEngine.selectRankedCandidates
      ? this.routingEngine.selectRankedCandidates(routingRequest)
      : [this.routingEngine.selectRoute(routingRequest)];

    const primaryCandidate = candidates[0];
    const primaryMode = usableMap?.get(primaryCandidate.provider) ?? "MANAGED";

    // Enforce Free Beta cost-protection caps on managed requests (BYOK is exempt)
    if (
      primaryMode === "MANAGED" &&
      request.tenantId &&
      this.usageService?.countManagedRequestsSince
    ) {
      if (this.dailyManagedRequestCap > 0) {
        const dayStart = new Date();
        dayStart.setUTCHours(0, 0, 0, 0);
        const dailyCount = await this.usageService.countManagedRequestsSince(
          request.tenantId,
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
          request.tenantId,
          monthStart
        );
        if (monthlyCount >= this.monthlyManagedRequestCap) {
          throw new ClientRateLimitError(
            "Free Beta monthly managed usage cap reached."
          );
        }
      }
    }

    try {
      const response = await this.executionOrchestrator.execute({
        candidates,
        request,
        correlationId: requestId,
      });

      const executionMode = response.routing?.executionMode ?? "MANAGED";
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
        await this.cacheService.set(request, response);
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
      const latencyMs = Math.max(0, Math.round(performance.now() - startTime));
      const primary = candidates[0];
      const errorCode =
        error instanceof AppError ? error.code : "INTERNAL_ERROR";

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
