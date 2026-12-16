import { describe, expect, it, vi } from "vitest";
import { NoopExecutionLogger } from "../src/modules/execution/execution.logger.js";
import { ChatService } from "../src/services/chat.service.js";
import type { LLMProvider } from "../src/services/providers/interfaces/llm-provider.interface.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import { InMemoryLatencyTracker } from "../src/services/routing/latency-tracker.js";
import { InMemoryProviderHealthTracker } from "../src/services/routing/provider-health.js";
import {
  ProviderServiceError,
  UnsupportedProviderError,
} from "../src/utils/errors.js";

describe("ChatService", () => {
  it("delegates completion generation to the resolved provider", async () => {
    const registry = new ProviderRegistry();
    const generateCompletion = vi.fn(async () => ({
      provider: "groq" as const,
      model: "llama-3.3-70b-versatile",
      content: "Hello from mock provider",
      usage: {
        promptTokens: 10,
        completionTokens: 15,
        totalTokens: 25,
      },
      latencyMs: 42,
    }));

    const mockProvider: LLMProvider = {
      providerId: "groq",
      getDefaultModel: () => "llama-3.3-70b-versatile",
      generateCompletion,
    };

    registry.register(mockProvider);
    const chatService = new ChatService(registry, {
      logger: new NoopExecutionLogger(),
    });

    const response = await chatService.createCompletion({
      provider: "groq",
      model: "default",
      messages: [{ role: "user", content: "Hello" }],
      temperature: 0.5,
      maxTokens: 200,
    });

    expect(generateCompletion).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "llama-3.3-70b-versatile",
        messages: [{ role: "user", content: "Hello" }],
        temperature: 0.5,
        maxTokens: 200,
        timeoutMs: expect.any(Number),
        signal: expect.any(AbortSignal),
      })
    );
    expect(response.content).toBe("Hello from mock provider");
    expect(response.routing).toEqual(
      expect.objectContaining({
        provider: "groq",
        model: "llama-3.3-70b-versatile",
        strategy: "explicit",
      })
    );
  });

  it("throws UnsupportedProviderError when provider is not registered", async () => {
    const registry = new ProviderRegistry();
    const chatService = new ChatService(registry);

    await expect(
      chatService.createCompletion({
        provider: "openai",
        messages: [{ role: "user", content: "Hello" }],
      })
    ).rejects.toThrow(UnsupportedProviderError);
  });

  it("routes automatic requests and records health and latency observations", async () => {
    const registry = new ProviderRegistry();
    const generateCompletion = vi.fn(async () => ({
      provider: "groq" as const,
      model: "openai/gpt-oss-20b",
      content: "Auto-routed response",
      usage: { promptTokens: 8, completionTokens: 12, totalTokens: 20 },
      latencyMs: 120,
    }));

    registry.register({
      providerId: "groq",
      getDefaultModel: () => "openai/gpt-oss-120b",
      generateCompletion,
    });

    const latencyTracker = new InMemoryLatencyTracker();
    const healthTracker = new InMemoryProviderHealthTracker();
    const chatService = new ChatService(registry, {
      latencyTracker,
      healthTracker,
    });

    const response = await chatService.createCompletion({
      provider: "auto",
      model: "auto",
      routingStrategy: "cost_optimized",
      messages: [{ role: "user", content: "Hello" }],
    });

    expect(response.routing?.strategy).toBe("cost_optimized");
    expect(response.routing?.model).toBe("openai/gpt-oss-20b");
    expect(latencyTracker.getAverageLatency("groq", "openai/gpt-oss-20b")).toBe(
      120
    );
    expect(healthTracker.getHealthStatus("groq").availabilityScore).toBe(1);
  });

  it("records provider failure without silently falling back", async () => {
    const registry = new ProviderRegistry();
    registry.register({
      providerId: "groq",
      getDefaultModel: () => "llama-3.3-70b-versatile",
      generateCompletion: vi.fn().mockRejectedValue(new Error("Upstream down")),
    });

    const healthTracker = new InMemoryProviderHealthTracker();
    const chatService = new ChatService(registry, {
      healthTracker,
      executionConfig: { retry: { maxAttemptsPerProvider: 1 } },
      logger: new NoopExecutionLogger(),
    });

    await expect(
      chatService.createCompletion({
        provider: "groq",
        model: "default",
        messages: [{ role: "user", content: "Hello" }],
      })
    ).rejects.toThrow(ProviderServiceError);

    expect(healthTracker.getHealthStatus("groq").consecutiveFailures).toBe(1);
  });
});
