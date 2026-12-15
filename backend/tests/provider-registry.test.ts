import { describe, expect, it, vi } from "vitest";
import type { LLMProvider } from "../src/services/providers/interfaces/llm-provider.interface.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import { UnsupportedProviderError } from "../src/utils/errors.js";

function createMockProvider(providerId: "groq" | "openai" = "groq"): LLMProvider {
  return {
    providerId,
    getDefaultModel: () => "mock-model",
    generateCompletion: vi.fn(async () => ({
      provider: providerId,
      model: "mock-model",
      content: "mock response",
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      latencyMs: 12,
    })),
  };
}

describe("ProviderRegistry", () => {
  it("registers and retrieves a provider by ID", () => {
    const registry = new ProviderRegistry();
    const provider = createMockProvider("groq");

    registry.register(provider);

    expect(registry.has("groq")).toBe(true);
    expect(registry.get("groq")).toBe(provider);
    expect(registry.listProviders()).toEqual(["groq"]);
  });

  it("lazily initializes and caches a provider registered via factory", () => {
    const registry = new ProviderRegistry();
    const provider = createMockProvider("groq");
    const factoryFn = vi.fn(() => provider);

    registry.registerFactory("groq", factoryFn);

    expect(registry.has("groq")).toBe(true);
    expect(factoryFn).not.toHaveBeenCalled();

    const first = registry.get("groq");
    const second = registry.get("groq");

    expect(first).toBe(provider);
    expect(second).toBe(provider);
    expect(factoryFn).toHaveBeenCalledTimes(1);
  });

  it("throws UnsupportedProviderError for unregistered providers", () => {
    const registry = new ProviderRegistry();

    expect(registry.has("openai")).toBe(false);
    expect(() => registry.get("openai")).toThrow(UnsupportedProviderError);
    expect(() => registry.get("unknown")).toThrow(
      "Unsupported or unavailable provider: 'unknown'."
    );
  });
});
