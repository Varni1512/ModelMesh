import type { ChatMessage } from "../../types/llm.types.js";
import type { EstimatedCost, ModelCatalogEntry } from "./routing.types.js";

export interface CostEstimatorOptions {
  charsPerToken?: number;
  currency?: string;
  defaultMaxOutputTokens?: number;
}

const TOKENS_PER_MESSAGE_OVERHEAD = 4;

/**
 * Estimates pre-request token usage and cost for routing decisions.
 * Produces estimates only; not a substitute for actual provider billing.
 */
export class CostEstimator {
  private readonly charsPerToken: number;
  private readonly currency: string;
  private readonly defaultMaxOutputTokens: number;

  constructor(options: CostEstimatorOptions = {}) {
    this.charsPerToken = options.charsPerToken ?? 4;
    this.currency = options.currency ?? "USD";
    this.defaultMaxOutputTokens = options.defaultMaxOutputTokens ?? 512;
  }

  public estimateInputTokens(messages: readonly ChatMessage[]): number {
    if (messages.length === 0) {
      return 0;
    }

    let totalTokens = 0;
    for (const message of messages) {
      const charCount = message.role.length + message.content.length;
      totalTokens +=
        Math.ceil(charCount / this.charsPerToken) + TOKENS_PER_MESSAGE_OVERHEAD;
    }

    return totalTokens;
  }

  public estimateOutputTokens(
    model: ModelCatalogEntry,
    requestedMaxTokens?: number
  ): number {
    if (requestedMaxTokens !== undefined) {
      return requestedMaxTokens;
    }
    return Math.min(this.defaultMaxOutputTokens, model.maxOutputTokens);
  }

  public estimateCost(
    model: ModelCatalogEntry,
    messages: readonly ChatMessage[],
    requestedMaxTokens?: number
  ): EstimatedCost {
    const estimatedInputTokens = this.estimateInputTokens(messages);
    const estimatedOutputTokens = this.estimateOutputTokens(
      model,
      requestedMaxTokens
    );

    const rawAmount =
      (estimatedInputTokens / 1_000_000) * model.inputPricePerMillionTokens +
      (estimatedOutputTokens / 1_000_000) * model.outputPricePerMillionTokens;

    return {
      amount: Number(rawAmount.toFixed(8)),
      currency: this.currency,
      isEstimate: true,
      estimatedInputTokens,
      estimatedOutputTokens,
    };
  }
}
