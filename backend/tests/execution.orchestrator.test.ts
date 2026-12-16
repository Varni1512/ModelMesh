import { describe, expect, it, vi } from "vitest";
import { createExecutionConfig } from "../src/modules/execution/execution.config.js";
import { ExecutionOrchestrator } from "../src/modules/execution/execution.orchestrator.js";
import type { ExecutionLogEntry } from "../src/modules/execution/execution.types.js";
import { ChatService } from "../src/services/chat.service.js";
import type { LLMProvider } from "../src/services/providers/interfaces/llm-provider.interface.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import { InMemoryLatencyTracker } from "../src/services/routing/latency-tracker.js";
import { ModelCatalog } from "../src/services/routing/model.catalog.js";
import { InMemoryProviderHealthTracker } from "../src/services/routing/provider-health.js";
import { RoutingEngine } from "../src/services/routing/routing.engine.js";
import type {
  ModelCatalogEntry,
  RoutingDecision,
} from "../src/services/routing/routing.types.js";
import {
  ExecutionDeadlineExceededError,
  ProviderAuthenticationError,
  ProviderRateLimitError,
  ProviderServiceError,
  ProviderTimeoutError,
} from "../src/utils/errors.js";

function makeDecision(
  provider: "groq" | "openai" | "gemini",
  model: string,
  strategy: RoutingDecision["strategy"] = "cost_optimized"
): RoutingDecision {
  return {
    provider,
    model,
    strategy,
    estimatedCost: {
      amount: 0.0001,
      currency: "USD",
      isEstimate: true,
      estimatedInputTokens: 10,
      estimatedOutputTokens: 100,
    },
    selectionReason: "Test candidate",
    candidateCount: 2,
  };
}

describe("ExecutionOrchestrator - Retry, Deadline & Fallback", () => {
  const baseRequest = {
    provider: "auto",
    model: "auto",
    messages: [{ role: "user" as const, content: "Hello" }],
  };

  it("retries on transient failure and succeeds on 2nd and 3rd attempts", async () => {
    const registry = new ProviderRegistry();
    const generateCompletion = vi
      .fn()
      .mockRejectedValueOnce(new ProviderServiceError("groq"))
      .mockRejectedValueOnce(new ProviderTimeoutError("groq"))
      .mockResolvedValueOnce({
        provider: "groq",
        model: "m1",
        content: "Recovered on 3rd attempt",
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        latencyMs: 50,
      });

    registry.register({
      providerId: "groq",
      getDefaultModel: () => "m1",
      generateCompletion,
    });

    const sleeps: number[] = [];
    const logs: ExecutionLogEntry[] = [];
    const orchestrator = new ExecutionOrchestrator({
      providerRegistry: registry,
      healthTracker: new InMemoryProviderHealthTracker({
        consecutiveFailureThreshold: 5,
      }),
      latencyTracker: new InMemoryLatencyTracker(),
      config: createExecutionConfig({
        retry: {
          maxAttemptsPerProvider: 3,
          initialRetryDelayMs: 300,
          backoffMultiplier: 2,
          jitterEnabled: false,
        },
      }),
      logger: { log: (e) => logs.push(e) },
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
    });

    const result = await orchestrator.execute({
      candidates: [makeDecision("groq", "m1")],
      request: baseRequest,
      correlationId: "corr-retry-3",
    });

    expect(result.content).toBe("Recovered on 3rd attempt");
    expect(sleeps).toEqual([300, 600]);
    expect(result.routing?.attemptCount).toBe(3);
    expect(result.routing?.retryCount).toBe(2);
    expect(result.routing?.fallbackUsed).toBe(false);
    expect(logs.some((l) => l.event === "retry.scheduled")).toBe(true);
    expect(logs.some((l) => l.event === "provider.execution.succeeded")).toBe(
      true
    );
  });

  it("stops retrying and falls back to the next eligible provider/model without duplicate attempts", async () => {
    const registry = new ProviderRegistry();
    const groqFn = vi.fn().mockRejectedValue(new ProviderServiceError("groq"));
    const openaiFn = vi.fn().mockResolvedValue({
      provider: "openai",
      model: "gpt-4o-mini",
      content: "Fallback succeeded",
      usage: { promptTokens: 5, completionTokens: 10, totalTokens: 15 },
      latencyMs: 80,
    });

    registry.register({
      providerId: "groq",
      getDefaultModel: () => "groq-1",
      generateCompletion: groqFn,
    });
    registry.register({
      providerId: "openai",
      getDefaultModel: () => "gpt-4o-mini",
      generateCompletion: openaiFn,
    });

    const orchestrator = new ExecutionOrchestrator({
      providerRegistry: registry,
      healthTracker: new InMemoryProviderHealthTracker({
        consecutiveFailureThreshold: 5,
      }),
      latencyTracker: new InMemoryLatencyTracker(),
      config: createExecutionConfig({
        retry: {
          maxAttemptsPerProvider: 2,
          maxFallbackProviders: 2,
          initialRetryDelayMs: 10,
          jitterEnabled: false,
        },
      }),
      logger: { log: () => {} },
      sleepFn: async () => {},
    });

    const candidates = [
      makeDecision("groq", "groq-1"),
      makeDecision("groq", "groq-1"), // duplicate should be skipped
      makeDecision("openai", "gpt-4o-mini"),
    ];

    const result = await orchestrator.execute({
      candidates,
      request: baseRequest,
    });

    expect(groqFn).toHaveBeenCalledTimes(2);
    expect(openaiFn).toHaveBeenCalledTimes(1);
    expect(result.provider).toBe("openai");
    expect(result.routing?.fallbackUsed).toBe(true);
    expect(result.routing?.originalProvider).toBe("groq");
    expect(result.routing?.originalModel).toBe("groq-1");
    expect(result.routing?.attemptCount).toBe(3);
    expect(result.routing?.retryCount).toBe(1);
    expect(result.routing?.attemptedProviders).toEqual(["groq", "openai"]);
    expect(result.routing?.attemptedModels).toEqual(["groq-1", "gpt-4o-mini"]);
  });

  it("does not retry non-retryable authentication errors", async () => {
    const registry = new ProviderRegistry();
    const groqFn = vi
      .fn()
      .mockRejectedValue(new ProviderAuthenticationError("groq"));
    const openaiFn = vi.fn();

    registry.register({
      providerId: "groq",
      getDefaultModel: () => "groq-1",
      generateCompletion: groqFn,
    });
    registry.register({
      providerId: "openai",
      getDefaultModel: () => "gpt-4o-mini",
      generateCompletion: openaiFn,
    });

    const healthTracker = new InMemoryProviderHealthTracker({
      consecutiveFailureThreshold: 1,
    });
    const orchestrator = new ExecutionOrchestrator({
      providerRegistry: registry,
      healthTracker,
      latencyTracker: new InMemoryLatencyTracker(),
      logger: { log: () => {} },
      sleepFn: async () => {},
    });

    await expect(
      orchestrator.execute({
        candidates: [
          makeDecision("groq", "groq-1"),
          makeDecision("openai", "gpt-4o-mini"),
        ],
        request: baseRequest,
      })
    ).rejects.toThrow(ProviderAuthenticationError);

    expect(groqFn).toHaveBeenCalledTimes(1);
    expect(openaiFn).not.toHaveBeenCalled();
    expect(healthTracker.getHealthStatus("groq").circuitState).toBe("CLOSED");
  });

  it("enforces overall request deadline and prevents additional retries", async () => {
    let fakeNow = 1000;
    const registry = new ProviderRegistry();
    const groqFn = vi.fn().mockImplementation(async () => {
      fakeNow += 400;
      throw new ProviderRateLimitError("groq", 1000);
    });

    registry.register({
      providerId: "groq",
      getDefaultModel: () => "groq-1",
      generateCompletion: groqFn,
    });

    const orchestrator = new ExecutionOrchestrator({
      providerRegistry: registry,
      healthTracker: new InMemoryProviderHealthTracker(),
      latencyTracker: new InMemoryLatencyTracker(),
      config: createExecutionConfig({
        retry: {
          maxAttemptsPerProvider: 3,
          maxExecutionDeadlineMs: 500,
          initialRetryDelayMs: 300,
          jitterEnabled: false,
        },
      }),
      logger: { log: () => {} },
      nowFn: () => fakeNow,
      sleepFn: async (ms) => {
        fakeNow += ms;
      },
    });

    await expect(
      orchestrator.execute({
        candidates: [makeDecision("groq", "groq-1")],
        request: baseRequest,
      })
    ).rejects.toThrow(ProviderRateLimitError);

    expect(groqFn).toHaveBeenCalledTimes(1);
  });

  it("throws ExecutionDeadlineExceededError when deadline expires before an attempt", async () => {
    let fakeNow = 1000;
    const registry = new ProviderRegistry();
    registry.register({
      providerId: "groq",
      getDefaultModel: () => "groq-1",
      generateCompletion: vi.fn(),
    });

    const orchestrator = new ExecutionOrchestrator({
      providerRegistry: registry,
      healthTracker: new InMemoryProviderHealthTracker(),
      latencyTracker: new InMemoryLatencyTracker(),
      config: createExecutionConfig({
        retry: { maxExecutionDeadlineMs: 0 },
      }),
      logger: { log: () => {} },
      nowFn: () => fakeNow,
    });

    await expect(
      orchestrator.execute({
        candidates: [makeDecision("groq", "groq-1")],
        request: baseRequest,
      })
    ).rejects.toThrow(ExecutionDeadlineExceededError);
  });
});

describe("ChatService - Fallback Integration with RoutingEngine", () => {
  const models: ModelCatalogEntry[] = [
    {
      providerId: "groq",
      modelId: "groq-primary",
      displayName: "Groq Primary",
      inputPricePerMillionTokens: 0.05,
      outputPricePerMillionTokens: 0.05,
      maxContextWindow: 32_000,
      maxOutputTokens: 4_000,
      capabilities: ["text"],
      operational: true,
      initialLatencyEstimateMs: 200,
    },
    {
      providerId: "openai",
      modelId: "openai-backup",
      displayName: "OpenAI Backup",
      inputPricePerMillionTokens: 0.2,
      outputPricePerMillionTokens: 0.4,
      maxContextWindow: 32_000,
      maxOutputTokens: 4_000,
      capabilities: ["text"],
      operational: true,
      initialLatencyEstimateMs: 300,
    },
    {
      providerId: "gemini",
      modelId: "gemini-disabled",
      displayName: "Gemini Non-Operational",
      inputPricePerMillionTokens: 0.01,
      outputPricePerMillionTokens: 0.01,
      maxContextWindow: 32_000,
      maxOutputTokens: 4_000,
      capabilities: ["text"],
      operational: false,
      initialLatencyEstimateMs: 100,
    },
  ];

  function setupService(
    groqImpl: LLMProvider["generateCompletion"],
    openaiImpl: LLMProvider["generateCompletion"]
  ) {
    const registry = new ProviderRegistry();
    registry.register({
      providerId: "groq",
      getDefaultModel: () => "groq-primary",
      generateCompletion: groqImpl,
    });
    registry.register({
      providerId: "openai",
      getDefaultModel: () => "openai-backup",
      generateCompletion: openaiImpl,
    });

    const healthTracker = new InMemoryProviderHealthTracker({
      consecutiveFailureThreshold: 2,
      cooldownMs: 30_000,
    });
    const latencyTracker = new InMemoryLatencyTracker();
    const routingEngine = new RoutingEngine({
      providerRegistry: registry,
      modelCatalog: new ModelCatalog(models),
      healthTracker,
      latencyTracker,
    });

    const orchestrator = new ExecutionOrchestrator({
      providerRegistry: registry,
      healthTracker,
      latencyTracker,
      config: createExecutionConfig({
        retry: {
          maxAttemptsPerProvider: 1,
          maxFallbackProviders: 2,
          jitterEnabled: false,
        },
      }),
      logger: { log: () => {} },
      sleepFn: async () => {},
    });

    const chatService = new ChatService(registry, {
      routingEngine,
      healthTracker,
      latencyTracker,
      executionOrchestrator: orchestrator,
    });

    return { chatService, healthTracker };
  }

  it("does not silently fallback on explicit provider requests unless fallbackEligible is true", async () => {
    const groqFn = vi.fn().mockRejectedValue(new ProviderServiceError("groq"));
    const openaiFn = vi.fn().mockResolvedValue({
      provider: "openai",
      model: "openai-backup",
      content: "Backup response",
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      latencyMs: 50,
    });

    const { chatService } = setupService(groqFn, openaiFn);

    // Default explicit: no silent fallback
    await expect(
      chatService.createCompletion({
        provider: "groq",
        model: "groq-primary",
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderServiceError);
    expect(openaiFn).not.toHaveBeenCalled();

    // Explicit with fallbackEligible: true -> falls back to openai-backup
    const res = await chatService.createCompletion({
      provider: "groq",
      model: "groq-primary",
      messages: [{ role: "user", content: "Hi" }],
      routing: { fallbackEligible: true },
    });

    expect(res.provider).toBe("openai");
    expect(res.routing?.fallbackUsed).toBe(true);
    expect(res.routing?.originalProvider).toBe("groq");
  });

  it("skips circuit-open providers and never selects non-operational models", async () => {
    const groqFn = vi.fn().mockRejectedValue(new ProviderServiceError("groq"));
    const openaiFn = vi.fn().mockResolvedValue({
      provider: "openai",
      model: "openai-backup",
      content: "OpenAI handled it",
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      latencyMs: 60,
    });

    const { chatService, healthTracker } = setupService(groqFn, openaiFn);

    // Trip groq circuit breaker
    healthTracker.recordFailure("groq");
    healthTracker.recordFailure("groq");
    expect(healthTracker.getHealthStatus("groq").circuitState).toBe("OPEN");

    const res = await chatService.createCompletion({
      provider: "auto",
      model: "auto",
      routingStrategy: "cost_optimized",
      messages: [{ role: "user", content: "Hi" }],
    });

    expect(groqFn).not.toHaveBeenCalled();
    expect(res.provider).toBe("openai");
    expect(res.model).toBe("openai-backup");
  });
});
