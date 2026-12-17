import { env } from "../../config/env.js";
import type { ModelCatalogEntry } from "./routing.types.js";

/**
 * Sample configurable model catalog entries.
 * Token prices below are illustrative sample estimates for routing cost estimation
 * and should be overridden via configuration for production billing alignment.
 */
const DEFAULT_SAMPLE_MODELS: readonly ModelCatalogEntry[] = [
  {
    providerId: "groq",
    modelId: "openai/gpt-oss-20b",
    displayName: "GPT-OSS 20B (Groq)",
    inputPricePerMillionTokens: 0.075,
    outputPricePerMillionTokens: 0.3,
    maxContextWindow: 131_072,
    maxOutputTokens: 16_384,
    capabilities: ["text", "streaming", "structured_output", "tool_calling"],
    operational: true,
    initialLatencyEstimateMs: 250,
  },
  {
    providerId: "groq",
    modelId: "openai/gpt-oss-120b",
    displayName: "GPT-OSS 120B (Groq)",
    inputPricePerMillionTokens: 0.15,
    outputPricePerMillionTokens: 0.6,
    maxContextWindow: 131_072,
    maxOutputTokens: 16_384,
    capabilities: ["text", "streaming", "structured_output", "tool_calling"],
    operational: true,
    initialLatencyEstimateMs: 500,
  },
  {
    providerId: "openai",
    modelId: "gpt-4o-mini",
    displayName: "GPT-4o Mini (OpenAI)",
    inputPricePerMillionTokens: 0.15,
    outputPricePerMillionTokens: 0.6,
    maxContextWindow: 128_000,
    maxOutputTokens: 16_384,
    capabilities: [
      "text",
      "streaming",
      "structured_output",
      "tool_calling",
      "vision",
    ],
    operational: true,
    initialLatencyEstimateMs: 600,
  },
  {
    providerId: "openai",
    modelId: "gpt-4o",
    displayName: "GPT-4o (OpenAI)",
    inputPricePerMillionTokens: 2.5,
    outputPricePerMillionTokens: 10.0,
    maxContextWindow: 128_000,
    maxOutputTokens: 16_384,
    capabilities: [
      "text",
      "streaming",
      "structured_output",
      "tool_calling",
      "vision",
    ],
    operational: true,
    initialLatencyEstimateMs: 800,
  },
  {
    providerId: "gemini",
    modelId: "gemini-3-flash-preview",
    displayName: "Gemini 3 Flash Preview (Google)",
    inputPricePerMillionTokens: 0.1,
    outputPricePerMillionTokens: 0.4,
    maxContextWindow: 1_000_000,
    maxOutputTokens: 8_192,
    capabilities: [
      "text",
      "streaming",
      "structured_output",
      "tool_calling",
      "vision",
    ],
    operational: true,
    initialLatencyEstimateMs: 500,
  },
  {
    providerId: "gemini",
    modelId: "gemini-3.1-pro-preview",
    displayName: "Gemini 3.1 Pro Preview (Google)",
    inputPricePerMillionTokens: 1.25,
    outputPricePerMillionTokens: 5.0,
    maxContextWindow: 1_000_000,
    maxOutputTokens: 8_192,
    capabilities: [
      "text",
      "streaming",
      "structured_output",
      "tool_calling",
      "vision",
    ],
    operational: true,
    initialLatencyEstimateMs: 850,
  },
  {
    providerId: "anthropic",
    modelId: "claude-3-5-haiku-latest",
    displayName: "Claude 3.5 Haiku (Anthropic)",
    inputPricePerMillionTokens: 0.8,
    outputPricePerMillionTokens: 4.0,
    maxContextWindow: 200_000,
    maxOutputTokens: 8_192,
    capabilities: ["text", "streaming", "tool_calling", "vision"],
    operational: true,
    initialLatencyEstimateMs: 550,
  },
  {
    providerId: "anthropic",
    modelId: "claude-3-5-sonnet-latest",
    displayName: "Claude 3.5 Sonnet (Anthropic)",
    inputPricePerMillionTokens: 3.0,
    outputPricePerMillionTokens: 15.0,
    maxContextWindow: 200_000,
    maxOutputTokens: 8_192,
    capabilities: ["text", "streaming", "tool_calling", "vision"],
    operational: true,
    initialLatencyEstimateMs: 900,
  },
];

/**
 * Centralized catalog of LLM models and their capabilities, limits, and sample pricing.
 */
export class ModelCatalog {
  private readonly entries = new Map<string, ModelCatalogEntry>();

  constructor(initialModels: readonly ModelCatalogEntry[] = []) {
    for (const entry of initialModels) {
      this.registerModel(entry);
    }
  }

  private static makeKey(providerId: string, modelId: string): string {
    return `${providerId}:${modelId}`;
  }

  public registerModel(entry: ModelCatalogEntry): void {
    this.entries.set(ModelCatalog.makeKey(entry.providerId, entry.modelId), {
      ...entry,
      capabilities: [...entry.capabilities],
    });
  }

  public listAll(): ModelCatalogEntry[] {
    return Array.from(this.entries.values());
  }

  public listOperational(): ModelCatalogEntry[] {
    return this.listAll().filter((entry) => entry.operational);
  }

  public findByProvider(providerId: string): ModelCatalogEntry[] {
    return this.listAll().filter((entry) => entry.providerId === providerId);
  }

  public findModel(
    providerId: string,
    modelId: string
  ): ModelCatalogEntry | undefined {
    return this.entries.get(ModelCatalog.makeKey(providerId, modelId));
  }
}

export function createDefaultModelCatalog(): ModelCatalog {
  const catalog = new ModelCatalog(DEFAULT_SAMPLE_MODELS);

  if (
    env.groqDefaultModel &&
    !catalog.findModel("groq", env.groqDefaultModel)
  ) {
    catalog.registerModel({
      providerId: "groq",
      modelId: env.groqDefaultModel,
      displayName: `${env.groqDefaultModel} (Groq Default)`,
      inputPricePerMillionTokens: 0.5,
      outputPricePerMillionTokens: 0.75,
      maxContextWindow: 131_072,
      maxOutputTokens: 8_192,
      capabilities: ["text", "streaming"],
      operational: true,
      initialLatencyEstimateMs: 500,
    });
  }

  return catalog;
}
