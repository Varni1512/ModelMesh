import { describe, expect, it } from "vitest";
import { CostEstimator } from "../src/services/routing/cost-estimator.js";
import type { ModelCatalogEntry } from "../src/services/routing/routing.types.js";

const sampleModel: ModelCatalogEntry = {
  providerId: "groq",
  modelId: "sample-model",
  displayName: "Sample Model",
  inputPricePerMillionTokens: 1.0,
  outputPricePerMillionTokens: 2.0,
  maxContextWindow: 16_384,
  maxOutputTokens: 4_096,
  capabilities: ["text"],
  operational: true,
  initialLatencyEstimateMs: 300,
};

describe("CostEstimator", () => {
  it("estimates input tokens and cost using the configured formula", () => {
    const estimator = new CostEstimator({
      charsPerToken: 4,
      currency: "USD",
      defaultMaxOutputTokens: 500,
    });

    const messages = [{ role: "user" as const, content: "12345678" }];
    // role ("user" = 4) + content (8) = 12 chars -> ceil(12/4) + 4 overhead = 7 input tokens
    const estimate = estimator.estimateCost(sampleModel, messages, 1000);

    expect(estimate.isEstimate).toBe(true);
    expect(estimate.currency).toBe("USD");
    expect(estimate.estimatedInputTokens).toBe(7);
    expect(estimate.estimatedOutputTokens).toBe(1000);
    // (7 / 1_000_000) * 1.0 + (1000 / 1_000_000) * 2.0 = 0.002007
    expect(estimate.amount).toBe(0.002007);
  });

  it("uses defaultMaxOutputTokens capped by model.maxOutputTokens when maxTokens is omitted", () => {
    const estimator = new CostEstimator({ defaultMaxOutputTokens: 10_000 });
    const estimate = estimator.estimateCost(sampleModel, [
      { role: "user", content: "hi" },
    ]);

    expect(estimate.estimatedOutputTokens).toBe(4_096);
  });
});
