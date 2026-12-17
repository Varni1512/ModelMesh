import { describe, expect, it } from "vitest";
import {
  createDefaultModelCatalog,
  ModelCatalog,
} from "../src/services/routing/model.catalog.js";

describe("ModelCatalog", () => {
  it("lists operational models for all implemented providers (groq, openai, gemini, anthropic)", () => {
    const catalog = createDefaultModelCatalog();

    const operational = catalog.listOperational();
    const providers = new Set(operational.map((m) => m.providerId));

    expect(providers.has("groq")).toBe(true);
    expect(providers.has("openai")).toBe(true);
    expect(providers.has("gemini")).toBe(true);
    expect(providers.has("anthropic")).toBe(true);

    expect(catalog.findModel("openai", "gpt-4o-mini")?.operational).toBe(true);
    expect(
      catalog.findModel("gemini", "gemini-3-flash-preview")?.operational
    ).toBe(true);
    expect(
      catalog.findModel("anthropic", "claude-3-5-haiku-latest")?.operational
    ).toBe(true);
  });

  it("supports registering and looking up models by provider and model ID", () => {
    const catalog = new ModelCatalog();
    catalog.registerModel({
      providerId: "groq",
      modelId: "custom-model",
      displayName: "Custom Model",
      inputPricePerMillionTokens: 0.2,
      outputPricePerMillionTokens: 0.4,
      maxContextWindow: 32_768,
      maxOutputTokens: 4_096,
      capabilities: ["text", "tool_calling"],
      operational: true,
      initialLatencyEstimateMs: 400,
    });

    expect(catalog.findModel("groq", "custom-model")?.displayName).toBe(
      "Custom Model"
    );
    expect(catalog.findByProvider("groq")).toHaveLength(1);
    expect(catalog.findModel("groq", "missing")).toBeUndefined();
  });
});
