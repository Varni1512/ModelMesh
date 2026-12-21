import { describe, expect, it, vi } from "vitest";
import type { PricingService } from "../src/modules/billing/pricing.service.js";
import type { CacheService } from "../src/modules/cache/cache.service.js";
import type { ExecutionOrchestrator } from "../src/modules/execution/execution.orchestrator.js";
import type { ProviderConfigService } from "../src/modules/provider-config/provider-config.service.js";
import type { UsageService } from "../src/modules/usage/usage.service.js";
import { ChatService } from "../src/services/chat.service.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import type { RouterInterface } from "../src/services/routing/router.interface.js";
import type { ChatCompletionResponse } from "../src/types/llm.types.js";
import { ClientRateLimitError, ProviderTimeoutError } from "../src/utils/errors.js";

function createMockPricingService(chargeMicroUsd = 200n) {
  return {
    calculateCharge: vi.fn(async () => ({
      amountMicroUsd: chargeMicroUsd,
      pricing: {
        provider: "GROQ",
        model: "llama-3.1-8b-instant",
        inputPricePerMillionMicroUsd: 50_000n,
        outputPricePerMillionMicroUsd: 80_000n,
        cachedInputPricePerMillionMicroUsd: 25_000n,
        currency: "USD",
        version: "2026-12-v1",
        effectiveFrom: new Date(),
      },
    })),
  } as unknown as PricingService;
}

function createBaseRoutingEngine() {
  return {
    selectRoute: vi.fn(() => ({
      provider: "groq",
      model: "llama-3.1-8b-instant",
      strategy: "explicit",
      estimatedCost: { amount: 0.0001, currency: "USD" },
      selectionReason: "Explicit test route",
    })),
    selectRankedCandidates: vi.fn(() => [
      {
        provider: "groq",
        model: "llama-3.1-8b-instant",
        strategy: "explicit",
        estimatedCost: { amount: 0.0001, currency: "USD" },
        selectionReason: "Explicit test route",
      },
    ]),
  } as unknown as RouterInterface;
}

describe("ChatService Free Beta execution & usage metering", () => {
  it("executes MANAGED requests without wallet balance and records FREE_BETA usage with $0 charge", async () => {
    const pricingService = createMockPricingService(200n);
    const usageService = {
      recordUsageSafely: vi.fn(async () => undefined),
      countManagedRequestsSince: vi.fn(async () => 0),
    } as unknown as UsageService;

    const orchestrator = {
      execute: vi.fn(async (): Promise<ChatCompletionResponse> => ({
        provider: "groq",
        model: "llama-3.1-8b-instant",
        content: "Hello Free Beta",
        usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
        latencyMs: 50,
        routing: {
          strategy: "explicit",
          provider: "groq",
          model: "llama-3.1-8b-instant",
          originalProvider: "groq",
          originalModel: "llama-3.1-8b-instant",
          executionMode: "MANAGED",
          fallbackUsed: false,
          attemptCount: 1,
          retryCount: 0,
          attemptedProviders: ["groq"],
          attemptedModels: ["llama-3.1-8b-instant"],
          totalLatencyMs: 50,
          estimatedCost: { amount: 0.0001, currency: "USD" },
          selectionReason: "Explicit",
        },
      })),
    } as unknown as ExecutionOrchestrator;

    const chatService = new ChatService(new ProviderRegistry(), {
      routingEngine: createBaseRoutingEngine(),
      executionOrchestrator: orchestrator,
      usageService,
      pricingService,
      freeBetaCaps: { dailyManagedRequestCap: 100, monthlyManagedRequestCap: 1000 },
    });

    const response = await chatService.createCompletion({
      tenantId: "tenant-1",
      provider: "groq",
      model: "llama-3.1-8b-instant",
      messages: [{ role: "user", content: "Hi" }],
      maxTokens: 100,
    });

    expect(response.content).toBe("Hello Free Beta");
    expect(usageService.recordUsageSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        executionMode: "MANAGED",
        billingStatus: "FREE_BETA",
        billableAmountMicroUsd: 0n,
        walletTransactionId: null,
        pricingVersion: "2026-12-v1",
        estimatedCost: "0.00020000",
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150,
      })
    );
  });

  it("enforces Free Beta daily managed request cap for cost protection", async () => {
    const usageService = {
      recordUsageSafely: vi.fn(async () => undefined),
      countManagedRequestsSince: vi.fn(async () => 10),
    } as unknown as UsageService;

    const orchestrator = {
      execute: vi.fn(),
    } as unknown as ExecutionOrchestrator;

    const chatService = new ChatService(new ProviderRegistry(), {
      routingEngine: createBaseRoutingEngine(),
      executionOrchestrator: orchestrator,
      usageService,
      freeBetaCaps: { dailyManagedRequestCap: 10, monthlyManagedRequestCap: 100 },
    });

    await expect(
      chatService.createCompletion({
        tenantId: "tenant-1",
        provider: "groq",
        model: "llama-3.1-8b-instant",
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toBeInstanceOf(ClientRateLimitError);

    expect(orchestrator.execute).not.toHaveBeenCalled();
  });

  it("enforces Free Beta monthly managed request cap when daily cap is not reached", async () => {
    const usageService = {
      recordUsageSafely: vi.fn(async () => undefined),
      countManagedRequestsSince: vi
        .fn()
        .mockResolvedValueOnce(5)
        .mockResolvedValueOnce(50),
    } as unknown as UsageService;

    const orchestrator = {
      execute: vi.fn(),
    } as unknown as ExecutionOrchestrator;

    const chatService = new ChatService(new ProviderRegistry(), {
      routingEngine: createBaseRoutingEngine(),
      executionOrchestrator: orchestrator,
      usageService,
      freeBetaCaps: { dailyManagedRequestCap: 20, monthlyManagedRequestCap: 50 },
    });

    await expect(
      chatService.createCompletion({
        tenantId: "tenant-1",
        provider: "groq",
        model: "llama-3.1-8b-instant",
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toBeInstanceOf(ClientRateLimitError);

    expect(orchestrator.execute).not.toHaveBeenCalled();
  });

  it("records failed MANAGED requests with NOT_APPLICABLE billingStatus and $0 charge", async () => {
    const usageService = {
      recordUsageSafely: vi.fn(async () => undefined),
      countManagedRequestsSince: vi.fn(async () => 0),
    } as unknown as UsageService;
    const orchestrator = {
      execute: vi.fn(async () => {
        throw new ProviderTimeoutError("groq");
      }),
    } as unknown as ExecutionOrchestrator;

    const chatService = new ChatService(new ProviderRegistry(), {
      routingEngine: createBaseRoutingEngine(),
      executionOrchestrator: orchestrator,
      usageService,
    });

    await expect(
      chatService.createCompletion({
        tenantId: "tenant-1",
        provider: "groq",
        model: "llama-3.1-8b-instant",
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toBeInstanceOf(ProviderTimeoutError);

    expect(usageService.recordUsageSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "FAILED",
        billingStatus: "NOT_APPLICABLE",
        billableAmountMicroUsd: 0n,
      })
    );
  });

  it("allows BYOK execution without managed cap checks or credit deductions", async () => {
    const usageService = {
      recordUsageSafely: vi.fn(async () => undefined),
      countManagedRequestsSince: vi.fn(async () => 99999),
    } as unknown as UsageService;
    const providerConfigService = {
      getUsableProvidersForTenant: vi.fn(
        async () => new Map([["groq", "BYOK"]] as const)
      ),
    } as unknown as ProviderConfigService;

    const orchestrator = {
      execute: vi.fn(async (): Promise<ChatCompletionResponse> => ({
        provider: "groq",
        model: "llama-3.1-8b-instant",
        content: "BYOK reply",
        usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
        latencyMs: 30,
        routing: {
          strategy: "explicit",
          provider: "groq",
          model: "llama-3.1-8b-instant",
          originalProvider: "groq",
          originalModel: "llama-3.1-8b-instant",
          executionMode: "BYOK",
          fallbackUsed: false,
          attemptCount: 1,
          retryCount: 0,
          attemptedProviders: ["groq"],
          attemptedModels: ["llama-3.1-8b-instant"],
          totalLatencyMs: 30,
          estimatedCost: { amount: 0.0001, currency: "USD" },
          selectionReason: "Explicit",
        },
      })),
    } as unknown as ExecutionOrchestrator;

    const chatService = new ChatService(new ProviderRegistry(), {
      routingEngine: createBaseRoutingEngine(),
      executionOrchestrator: orchestrator,
      usageService,
      providerConfigService,
      freeBetaCaps: { dailyManagedRequestCap: 10, monthlyManagedRequestCap: 50 },
    });

    const res = await chatService.createCompletion({
      tenantId: "tenant-1",
      provider: "groq",
      model: "llama-3.1-8b-instant",
      messages: [{ role: "user", content: "Hi" }],
    });

    expect(res.content).toBe("BYOK reply");
    expect(usageService.countManagedRequestsSince).not.toHaveBeenCalled();
    expect(usageService.recordUsageSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        executionMode: "BYOK",
        billingStatus: "NOT_APPLICABLE",
        billableAmountMicroUsd: 0n,
      })
    );
  });

  it("does not charge on cache hit (FREE_CACHE_HIT)", async () => {
    const usageService = {
      recordUsageSafely: vi.fn(async () => undefined),
    } as unknown as UsageService;

    const cacheService = {
      get: vi.fn(async () => ({
        provider: "groq",
        model: "llama-3.1-8b-instant",
        content: "Cached",
        usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
        latencyMs: 5,
        routing: {
          strategy: "explicit",
          executionMode: "MANAGED",
          estimatedCost: { amount: 0.0001, currency: "USD" },
        },
      })),
      getKeyVersion: () => "v1",
      getTtlSeconds: () => 300,
    } as unknown as CacheService;

    const chatService = new ChatService(new ProviderRegistry(), {
      cacheService,
      usageService,
    });

    const res = await chatService.createCompletion({
      tenantId: "tenant-1",
      provider: "groq",
      model: "llama-3.1-8b-instant",
      messages: [{ role: "user", content: "Hi" }],
    });

    expect(res.cache?.hit).toBe(true);
    expect(usageService.recordUsageSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        cacheHit: true,
        billingStatus: "FREE_CACHE_HIT",
        billableAmountMicroUsd: 0n,
      })
    );
  });
});
