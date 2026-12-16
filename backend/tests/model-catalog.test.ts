import { describe, expect, it } from "vitest";
import {
  createDefaultModelCatalog,
  ModelCatalog,
} from "../src/services/routing/model.catalog.js";

describe("ModelCatalog", () => {
  it("lists only operational models and keeps planned providers non-operational", () => {
    const catalog = createDefaultModelCatalog();

    const operational = catalog.listOperational();
    const all = catalog.listAll();

    expect(all.length).toBeGreaterThan(operational.length);
    expect(operational.every((m) => m.operational)).toBe(true);
    expect(operational.every((m) => m.providerId === "groq")).toBe(true);

    const openaiModel = catalog.findModel("openai", "gpt-4o-mini");
    const geminiModel = catalog.findModel("gemini", "gemini-2.0-flash");
    expect(openaiModel?.operational).toBe(false);
    expect(geminiModel?.operational).toBe(false);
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
