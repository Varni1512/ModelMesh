import { describe, expect, it, vi } from "vitest";
import type { ExecutionOrchestrator } from "../src/modules/execution/execution.orchestrator.js";
import { ManagedQuotaService } from "../src/modules/usage/managed-quota.service.js";
import type { UsageService } from "../src/modules/usage/usage.service.js";
import { ChatService } from "../src/services/chat.service.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import type { RouterInterface } from "../src/services/routing/router.interface.js";
import type { ChatCompletionResponse, LLMProvider } from "../src/types/llm.types.js";
import {
  ClientRateLimitError,
  ForbiddenError,
  ProviderTimeoutError,
} from "../src/utils/errors.js";

function createRegistryWith(providers: Array<"groq" | "gemini" | "openai">) {
  const registry = new ProviderRegistry();
  for (const id of providers) {
    const mockProvider = {
      providerId: id,
      displayName: id,
      defaultModel: id === "groq" ? "openai/gpt-oss-20b" : "gemini-3-flash-preview",
      generateCompletion: vi.fn(),
    } as unknown as LLMProvider;
    registry.register(mockProvider);
  }
  return registry;
}

describe("ManagedQuotaService (15 requests / 24h)", () => {
  it("enforces limit of 15 slots and rejects 16th with 429 ClientRateLimitError", async () => {
    const quota = new ManagedQuotaService({ limit: 15, windowHours: 24 });

    for (let i = 0; i < 15; i++) {
      const status = await quota.tryAcquireSlot("tenant-a");
      expect(status.used).toBe(i + 1);
      expect(status.remaining).toBe(15 - (i + 1));
    }

    await expect(quota.tryAcquireSlot("tenant-a")).rejects.toBeInstanceOf(
      ClientRateLimitError
    );

    // Separate tenant has independent quota
    const other = await quota.tryAcquireSlot("tenant-b");
    expect(other.used).toBe(1);
    expect(other.remaining).toBe(14);
  });

  it("prevents concurrent bursts from exceeding the 15-request quota", async () => {
    const quota = new ManagedQuotaService({ limit: 15, windowHours: 24 });
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => quota.tryAcquireSlot("tenant-burst"))
    );

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(15);
    expect(rejected).toHaveLength(5);
  });

  it("releases slot when provider execution fails so failed calls do not consume quota", async () => {
    const quota = new ManagedQuotaService({ limit: 2, windowHours: 24 });

    await quota.tryAcquireSlot("tenant-rel");
    await quota.releaseSlot("tenant-rel");

    const status = await quota.getQuotaStatus("tenant-rel");
    expect(status.used).toBe(0);
    expect(status.remaining).toBe(2);
  });
});

describe("ChatService API key permissions & Managed quota enforcement", () => {
  it("rejects with 403 ForbiddenError when API key has null/empty allowedModels", async () => {
    const chatService = new ChatService(createRegistryWith(["groq"]), {});

    await expect(
      chatService.createCompletion({
        tenantId: "t-1",
        provider: "groq",
        model: "openai/gpt-oss-20b",
        allowedModels: null,
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects with 403 ForbiddenError when requesting an unauthorized provider or model", async () => {
    const chatService = new ChatService(createRegistryWith(["groq", "gemini"]), {});

    await expect(
      chatService.createCompletion({
        tenantId: "t-1",
        provider: "openai",
        model: "gpt-4o-mini",
        allowedModels: { groq: ["openai/gpt-oss-20b"] },
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      chatService.createCompletion({
        tenantId: "t-1",
        provider: "groq",
        model: "openai/gpt-oss-120b",
        allowedModels: { groq: ["openai/gpt-oss-20b"] },
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("filters automatic routing candidates to only API-key-permitted models", async () => {
    const routingEngine = {
      selectRoute: vi.fn(),
      selectRankedCandidates: vi.fn(() => [
        {
          provider: "groq",
          model: "openai/gpt-oss-120b",
          strategy: "balanced",
          estimatedCost: { amount: 0.0001, currency: "USD" },
          selectionReason: "Primary",
        },
        {
          provider: "gemini",
          model: "gemini-3-flash-preview",
          strategy: "balanced",
          estimatedCost: { amount: 0.0001, currency: "USD" },
          selectionReason: "Secondary",
        },
      ]),
    } as unknown as RouterInterface;

    const orchestrator = {
      execute: vi.fn(async ({ candidates }): Promise<ChatCompletionResponse> => {
        expect(candidates).toHaveLength(1);
        expect(candidates[0].provider).toBe("gemini");
        expect(candidates[0].model).toBe("gemini-3-flash-preview");
        return {
          provider: "gemini",
          model: "gemini-3-flash-preview",
          content: "Filtered route OK",
          usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
          latencyMs: 40,
        };
      }),
    } as unknown as ExecutionOrchestrator;

    const chatService = new ChatService(createRegistryWith(["groq", "gemini"]), {
      routingEngine,
      executionOrchestrator: orchestrator,
    });

    const res = await chatService.createCompletion({
      tenantId: "t-1",
      provider: "auto",
      model: "auto",
      accountMode: "MANAGED",
      allowedModels: { gemini: ["gemini-3-flash-preview"] },
      messages: [{ role: "user", content: "Hi" }],
    });

    expect(res.provider).toBe("gemini");
  });

  it("releases Managed quota slot when provider execution throws", async () => {
    const managedQuotaService = new ManagedQuotaService({
      limit: 15,
      windowHours: 24,
    });
    const usageService = {
      recordUsageSafely: vi.fn(async () => undefined),
      countManagedRequestsSince: vi.fn(async () => 0),
    } as unknown as UsageService;

    const orchestrator = {
      execute: vi.fn(async () => {
        throw new ProviderTimeoutError("groq");
      }),
    } as unknown as ExecutionOrchestrator;

    const routingEngine = {
      selectRoute: vi.fn(),
      selectRankedCandidates: vi.fn(() => [
        {
          provider: "groq",
          model: "openai/gpt-oss-20b",
          strategy: "explicit",
          estimatedCost: { amount: 0.0001, currency: "USD" },
          selectionReason: "Explicit",
        },
      ]),
    } as unknown as RouterInterface;

    const chatService = new ChatService(createRegistryWith(["groq"]), {
      routingEngine,
      executionOrchestrator: orchestrator,
      usageService,
      managedQuotaService,
    });

    await expect(
      chatService.createCompletion({
        tenantId: "t-quota-fail",
        provider: "groq",
        model: "openai/gpt-oss-20b",
        accountMode: "MANAGED",
        allowedModels: { groq: ["openai/gpt-oss-20b"] },
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toBeInstanceOf(ProviderTimeoutError);

    const status = await managedQuotaService.getQuotaStatus("t-quota-fail");
    expect(status.used).toBe(0);
    expect(status.remaining).toBe(15);
  });
});
