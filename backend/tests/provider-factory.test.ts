import { afterEach, describe, expect, it, vi } from "vitest";

describe("ProviderFactory", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.resetModules();
  });

  it("creates a GroqAdapter when GROQ_API_KEY and GROQ_DEFAULT_MODEL are configured", async () => {
    process.env.PORT = "5001";
    process.env.GROQ_API_KEY = "test-groq-key";
    process.env.GROQ_DEFAULT_MODEL = "openai/gpt-oss-20b";

    const { GroqAdapter } = await import(
      "../src/services/providers/adapters/groq.adapter.js"
    );
    const { ProviderFactory } = await import(
      "../src/services/providers/provider-factory.js"
    );
    const factory = new ProviderFactory();
    const provider = factory.createProvider("groq");

    expect(provider).toBeInstanceOf(GroqAdapter);
    expect(provider.providerId).toBe("groq");
    expect(provider.getDefaultModel()).toBe("openai/gpt-oss-20b");
  });

  it("creates OpenAIAdapter, GeminiAdapter, and AnthropicAdapter when configured", async () => {
    process.env.PORT = "5001";
    process.env.OPENAI_API_KEY = "sk-test-openai";
    process.env.GEMINI_API_KEY = "AIza-test-gemini";
    process.env.ANTHROPIC_API_KEY = "sk-ant-test-anthropic";

    const { OpenAIAdapter } = await import(
      "../src/services/providers/adapters/openai.adapter.js"
    );
    const { GeminiAdapter } = await import(
      "../src/services/providers/adapters/gemini.adapter.js"
    );
    const { AnthropicAdapter } = await import(
      "../src/services/providers/adapters/anthropic.adapter.js"
    );
    const { ProviderFactory } = await import(
      "../src/services/providers/provider-factory.js"
    );
    const factory = new ProviderFactory();

    const openai = factory.createProvider("openai");
    const gemini = factory.createProvider("gemini");
    const anthropic = factory.createProvider("anthropic");

    expect(openai).toBeInstanceOf(OpenAIAdapter);
    expect(openai.providerId).toBe("openai");
    expect(gemini).toBeInstanceOf(GeminiAdapter);
    expect(gemini.providerId).toBe("gemini");
    expect(anthropic).toBeInstanceOf(AnthropicAdapter);
    expect(anthropic.providerId).toBe("anthropic");
  });

  it("throws ProviderConfigurationError when provider API keys or Groq default model are missing", async () => {
    process.env.PORT = "5001";
    process.env.GROQ_API_KEY = "";
    process.env.GROQ_DEFAULT_MODEL = "openai/gpt-oss-20b";
    process.env.OPENAI_API_KEY = "";
    process.env.GEMINI_API_KEY = "";
    process.env.ANTHROPIC_API_KEY = "";

    const { ProviderConfigurationError } = await import(
      "../src/utils/errors.js"
    );
    const { ProviderFactory } = await import(
      "../src/services/providers/provider-factory.js"
    );
    const factory = new ProviderFactory();

    expect(() => factory.createProvider("groq")).toThrow(
      ProviderConfigurationError
    );
    expect(() => factory.createProvider("openai")).toThrow(
      ProviderConfigurationError
    );
    expect(() => factory.createProvider("gemini")).toThrow(
      ProviderConfigurationError
    );
    expect(() => factory.createProvider("anthropic")).toThrow(
      ProviderConfigurationError
    );
  });

  it("throws ProviderConfigurationError when GROQ_DEFAULT_MODEL is missing", async () => {
    process.env.PORT = "5001";
    process.env.GROQ_API_KEY = "test-groq-key";
    process.env.GROQ_DEFAULT_MODEL = "";

    const { ProviderConfigurationError } = await import(
      "../src/utils/errors.js"
    );
    const { ProviderFactory } = await import(
      "../src/services/providers/provider-factory.js"
    );
    const factory = new ProviderFactory();

    expect(() => factory.createProvider("groq")).toThrow(
      ProviderConfigurationError
    );
  });

  it("throws UnsupportedProviderError for unknown providers", async () => {
    const { UnsupportedProviderError } = await import(
      "../src/utils/errors.js"
    );
    const { ProviderFactory } = await import(
      "../src/services/providers/provider-factory.js"
    );
    const factory = new ProviderFactory();

    expect(() => factory.createProvider("unknown-vendor")).toThrow(
      UnsupportedProviderError
    );
  });

  it("marks unconfigured providers unavailable in createDefaultProviderRegistry without failing startup", async () => {
    process.env.PORT = "5001";
    process.env.GROQ_API_KEY = "test-groq-key";
    process.env.GROQ_DEFAULT_MODEL = "openai/gpt-oss-20b";
    process.env.OPENAI_API_KEY = "";
    process.env.GEMINI_API_KEY = "";
    process.env.ANTHROPIC_API_KEY = "";

    const { createDefaultProviderRegistry } = await import(
      "../src/services/providers/provider-registry.js"
    );
    const registry = createDefaultProviderRegistry();

    expect(registry.isAvailable("groq")).toBe(true);
    expect(registry.isAvailable("openai")).toBe(false);
    expect(registry.isAvailable("gemini")).toBe(false);
    expect(registry.isAvailable("anthropic")).toBe(false);
  });
});
