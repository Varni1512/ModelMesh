import { describe, expect, it, vi } from "vitest";
import type { LLMProvider } from "../src/services/providers/interfaces/llm-provider.interface.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import { InMemoryLatencyTracker } from "../src/services/routing/latency-tracker.js";
import { ModelCatalog } from "../src/services/routing/model.catalog.js";
import { InMemoryProviderHealthTracker } from "../src/services/routing/provider-health.js";
import { RoutingEngine } from "../src/services/routing/routing.engine.js";
import type { ModelCatalogEntry } from "../src/services/routing/routing.types.js";
import {
  NoEligibleModelError,
  UnsupportedModelError,
  UnsupportedProviderError,
} from "../src/utils/errors.js";

function makeProvider(
  providerId: "groq" | "openai" | "gemini",
  defaultModel: string
): LLMProvider {
  return {
    providerId,
    getDefaultModel: () => defaultModel,
    generateCompletion: vi.fn(),
  };
}

const testModels: ModelCatalogEntry[] = [
  {
    providerId: "groq",
    modelId: "groq-cheap-slow",
    displayName: "Groq Cheap Slow",
    inputPricePerMillionTokens: 0.05,
    outputPricePerMillionTokens: 0.05,
    maxContextWindow: 16_000,
    maxOutputTokens: 4_000,
    capabilities: ["text"],
    operational: true,
    initialLatencyEstimateMs: 900,
  },
  {
    providerId: "groq",
    modelId: "groq-expensive-fast",
    displayName: "Groq Expensive Fast",
    inputPricePerMillionTokens: 2.0,
    outputPricePerMillionTokens: 4.0,
    maxContextWindow: 128_000,
    maxOutputTokens: 16_000,
    capabilities: ["text", "structured_output", "tool_calling"],
    operational: true,
    initialLatencyEstimateMs: 200,
  },
  {
    providerId: "openai",
    modelId: "openai-balanced",
    displayName: "OpenAI Balanced",
    inputPricePerMillionTokens: 0.5,
    outputPricePerMillionTokens: 1.0,
    maxContextWindow: 128_000,
    maxOutputTokens: 8_000,
    capabilities: ["text", "vision"],
    operational: true,
    initialLatencyEstimateMs: 400,
  },
  {
    providerId: "gemini",
    modelId: "gemini-planned",
    displayName: "Gemini Planned",
    inputPricePerMillionTokens: 0.01,
    outputPricePerMillionTokens: 0.01,
    maxContextWindow: 1_000_000,
    maxOutputTokens: 8_000,
    capabilities: ["text"],
    operational: false,
    initialLatencyEstimateMs: 100,
  },
];

function setupEngine(options?: { registerOpenAI?: boolean }) {
  const registry = new ProviderRegistry();
  registry.register(makeProvider("groq", "groq-cheap-slow"));
  if (options?.registerOpenAI) {
    registry.register(makeProvider("openai", "openai-balanced"));
  }

  const catalog = new ModelCatalog(testModels);
  const latencyTracker = new InMemoryLatencyTracker();
  const healthTracker = new InMemoryProviderHealthTracker({
    consecutiveFailureThreshold: 2,
    cooldownMs: 30_000,
  });

  const engine = new RoutingEngine({
    providerRegistry: registry,
    modelCatalog: catalog,
    latencyTracker,
    healthTracker,
  });

  return { engine, latencyTracker, healthTracker };
}

describe("RoutingEngine", () => {
  const baseMessages = [{ role: "user" as const, content: "Explain routing." }];

  it("selects the lowest-cost eligible model under cost_optimized", () => {
    const { engine } = setupEngine({ registerOpenAI: true });

    const decision = engine.selectRoute({
      provider: "auto",
      model: "auto",
      messages: baseMessages,
      maxTokens: 500,
      routingConfig: { strategy: "cost_optimized" },
    });

    expect(decision.provider).toBe("groq");
    expect(decision.model).toBe("groq-cheap-slow");
    expect(decision.strategy).toBe("cost_optimized");
    expect(decision.estimatedCost.isEstimate).toBe(true);
    expect(decision.estimatedCost.currency).toBe("USD");
  });

  it("ignores non-operational and unregistered models", () => {
    const { engine } = setupEngine({ registerOpenAI: false });

    const decision = engine.selectRoute({
      provider: "auto",
      model: "auto",
      messages: baseMessages,
      routingConfig: { strategy: "cost_optimized" },
    });

    // gemini-planned (0.01) is non-operational; openai-balanced is unregistered
    expect(decision.provider).toBe("groq");
  });

  it("selects lowest observed latency under latency_optimized and uses initial estimate when unobserved", () => {
    const { engine, latencyTracker } = setupEngine({ registerOpenAI: true });

    // Without observations, groq-expensive-fast has initialLatencyEstimateMs=200
    const initialDecision = engine.selectRoute({
      provider: "auto",
      model: "auto",
      messages: baseMessages,
      routingConfig: { strategy: "latency_optimized" },
    });
    expect(initialDecision.model).toBe("groq-expensive-fast");

    // Record real latency observations making openai-balanced fastest
    latencyTracker.recordLatency("openai", "openai-balanced", 90);
    latencyTracker.recordLatency("groq", "groq-expensive-fast", 450);

    const observedDecision = engine.selectRoute({
      provider: "auto",
      model: "auto",
      messages: baseMessages,
      routingConfig: { strategy: "latency_optimized" },
    });
    expect(observedDecision.provider).toBe("openai");
    expect(observedDecision.model).toBe("openai-balanced");
  });

  it("prefers healthier providers under availability_optimized", () => {
    const { engine, healthTracker } = setupEngine({ registerOpenAI: true });

    healthTracker.recordSuccess("openai");
    healthTracker.recordFailure("groq");

    const decision = engine.selectRoute({
      provider: "auto",
      model: "auto",
      messages: baseMessages,
      routingConfig: { strategy: "availability_optimized" },
    });

    expect(decision.provider).toBe("openai");
    expect(decision.model).toBe("openai-balanced");
  });

  it("scores candidates using weighted normalization under balanced strategy", () => {
    const { engine, healthTracker } = setupEngine({ registerOpenAI: true });
    healthTracker.recordSuccess("openai");
    healthTracker.recordSuccess("groq");

    // Heavily weight cost -> selects groq-cheap-slow
    const costWeighted = engine.selectRoute({
      provider: "auto",
      model: "auto",
      messages: baseMessages,
      routingConfig: {
        strategy: "balanced",
        weights: { cost: 0.9, latency: 0.05, availability: 0.05 },
      },
    });
    expect(costWeighted.model).toBe("groq-cheap-slow");

    // Heavily weight latency -> selects groq-expensive-fast
    const latencyWeighted = engine.selectRoute({
      provider: "auto",
      model: "auto",
      messages: baseMessages,
      routingConfig: {
        strategy: "balanced",
        weights: { cost: 0.05, latency: 0.9, availability: 0.05 },
      },
    });
    expect(latencyWeighted.model).toBe("groq-expensive-fast");
  });

  it("enforces hard constraints: capabilities, maxTokens, maxEstimatedCost, maxLatencyMs", () => {
    const { engine } = setupEngine({ registerOpenAI: true });

    // Capability filter -> only groq-expensive-fast has structured_output
    const capDecision = engine.selectRoute({
      provider: "auto",
      model: "auto",
      messages: baseMessages,
      routingConfig: {
        strategy: "cost_optimized",
        requiredCapabilities: ["structured_output"],
      },
    });
    expect(capDecision.model).toBe("groq-expensive-fast");

    // maxOutputTokens filter -> groq-cheap-slow max is 4000
    const tokenDecision = engine.selectRoute({
      provider: "auto",
      model: "auto",
      messages: baseMessages,
      maxTokens: 6000,
      routingConfig: { strategy: "cost_optimized" },
    });
    expect(tokenDecision.model).toBe("openai-balanced");

    // maxEstimatedCost too low -> throws NoEligibleModelError
    expect(() =>
      engine.selectRoute({
        provider: "auto",
        model: "auto",
        messages: baseMessages,
        maxTokens: 1000,
        routingConfig: { strategy: "cost_optimized", maxEstimatedCost: 0.000001 },
      })
    ).toThrow(NoEligibleModelError);

    // maxLatencyMs too low -> throws NoEligibleModelError
    expect(() =>
      engine.selectRoute({
        provider: "auto",
        model: "auto",
        messages: baseMessages,
        routingConfig: { strategy: "latency_optimized", maxLatencyMs: 50 },
      })
    ).toThrow(NoEligibleModelError);
  });

  it("honors explicit selection and rejects unsupported providers or models without silent fallback", () => {
    const { engine } = setupEngine({ registerOpenAI: false });

    const explicit = engine.selectRoute({
      provider: "groq",
      model: "groq-expensive-fast",
      messages: baseMessages,
      routingConfig: { strategy: "explicit" },
    });
    expect(explicit.provider).toBe("groq");
    expect(explicit.model).toBe("groq-expensive-fast");

    expect(() =>
      engine.selectRoute({
        provider: "openai",
        model: "openai-balanced",
        messages: baseMessages,
        routingConfig: { strategy: "explicit" },
      })
    ).toThrow(UnsupportedProviderError);

    expect(() =>
      engine.selectRoute({
        provider: "groq",
        model: "non-existent-model",
        messages: baseMessages,
        routingConfig: { strategy: "explicit" },
      })
    ).toThrow(UnsupportedModelError);
  });

  it("excludes providers in health cooldown", () => {
    const { engine, healthTracker } = setupEngine({ registerOpenAI: true });

    healthTracker.recordFailure("groq");
    healthTracker.recordFailure("groq");

    const decision = engine.selectRoute({
      provider: "auto",
      model: "auto",
      messages: baseMessages,
      routingConfig: { strategy: "cost_optimized" },
    });

    expect(decision.provider).toBe("openai");
  });
});
