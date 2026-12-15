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
    process.env.GROQ_DEFAULT_MODEL = "llama-3.3-70b-versatile";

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
    expect(provider.getDefaultModel()).toBe("llama-3.3-70b-versatile");
  });

  it("throws ProviderConfigurationError when GROQ_API_KEY is missing", async () => {
    process.env.PORT = "5001";
    process.env.GROQ_API_KEY = "";
    process.env.GROQ_DEFAULT_MODEL = "llama-3.3-70b-versatile";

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

  it("throws UnsupportedProviderError for planned or unknown providers", async () => {
    const { UnsupportedProviderError } = await import(
      "../src/utils/errors.js"
    );
    const { ProviderFactory } = await import(
      "../src/services/providers/provider-factory.js"
    );
    const factory = new ProviderFactory();

    expect(() => factory.createProvider("openai")).toThrow(
      UnsupportedProviderError
    );
    expect(() => factory.createProvider("gemini")).toThrow(
      UnsupportedProviderError
    );
    expect(() => factory.createProvider("anthropic")).toThrow(
      UnsupportedProviderError
    );
  });
});
