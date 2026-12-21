import type { ProviderType } from "@prisma/client";
import { createDefaultModelCatalog, type ModelCatalog } from "../../services/routing/model.catalog.js";
import { toPrismaProviderType } from "../usage/usage.service.js";
import {
  calculateTokenChargeMicroUsd,
  type SafeProviderPricing,
} from "./billing.types.js";
import type {
  PricingRepository,
  ProviderPricingRecord,
} from "./pricing.repository.js";

export interface ResolvedPricing {
  provider: ProviderType;
  model: string;
  inputPricePerMillionMicroUsd: bigint;
  outputPricePerMillionMicroUsd: bigint;
  cachedInputPricePerMillionMicroUsd: bigint;
  currency: string;
  version: string;
}

export function toSafePricing(record: ProviderPricingRecord): SafeProviderPricing {
  return {
    id: record.id,
    provider: record.provider,
    model: record.model,
    inputPricePerMillionMicroUsd:
      record.inputPricePerMillionMicroUsd.toString(),
    outputPricePerMillionMicroUsd:
      record.outputPricePerMillionMicroUsd.toString(),
    cachedInputPricePerMillionMicroUsd:
      record.cachedInputPricePerMillionMicroUsd.toString(),
    currency: record.currency,
    version: record.version,
    effectiveFrom: record.effectiveFrom,
    isActive: record.isActive,
  };
}

export class PricingService {
  private readonly catalog: ModelCatalog;

  constructor(
    private readonly pricingRepository: PricingRepository,
    catalog?: ModelCatalog
  ) {
    this.catalog = catalog ?? createDefaultModelCatalog();
  }

  public async resolvePricing(
    provider: string,
    model: string
  ): Promise<ResolvedPricing> {
    const prismaProvider = toPrismaProviderType(provider);
    const dbPricing = await this.pricingRepository.findActivePricing(
      prismaProvider,
      model
    );

    if (dbPricing) {
      return {
        provider: dbPricing.provider,
        model: dbPricing.model,
        inputPricePerMillionMicroUsd: dbPricing.inputPricePerMillionMicroUsd,
        outputPricePerMillionMicroUsd: dbPricing.outputPricePerMillionMicroUsd,
        cachedInputPricePerMillionMicroUsd:
          dbPricing.cachedInputPricePerMillionMicroUsd,
        currency: dbPricing.currency,
        version: dbPricing.version,
      };
    }

    // Fallback to configured catalog sample rates if DB table isn't seeded for this model yet
    const catalogEntry = this.catalog.findModel(
      provider.toLowerCase(),
      model
    );
    const inputMicro = BigInt(
      Math.round((catalogEntry?.inputPricePerMillionTokens ?? 0.5) * 1_000_000)
    );
    const outputMicro = BigInt(
      Math.round((catalogEntry?.outputPricePerMillionTokens ?? 1.0) * 1_000_000)
    );

    return {
      provider: prismaProvider,
      model,
      inputPricePerMillionMicroUsd: inputMicro,
      outputPricePerMillionMicroUsd: outputMicro,
      cachedInputPricePerMillionMicroUsd: 0n,
      currency: "USD",
      version: "catalog-v1",
    };
  }

  public async calculateCharge(params: {
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens?: number;
  }): Promise<{ amountMicroUsd: bigint; pricing: ResolvedPricing }> {
    const pricing = await this.resolvePricing(params.provider, params.model);
    const amountMicroUsd = calculateTokenChargeMicroUsd({
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      cachedInputTokens: params.cachedInputTokens,
      inputPricePerMillionMicroUsd: pricing.inputPricePerMillionMicroUsd,
      outputPricePerMillionMicroUsd: pricing.outputPricePerMillionMicroUsd,
      cachedInputPricePerMillionMicroUsd:
        pricing.cachedInputPricePerMillionMicroUsd,
    });

    return { amountMicroUsd, pricing };
  }

  public async listActivePricing(): Promise<SafeProviderPricing[]> {
    try {
      const dbList = await this.pricingRepository.listActivePricing();
      if (dbList.length > 0) {
        return dbList.map(toSafePricing);
      }
    } catch {
      // Fall back to catalog listing if DB unavailable
    }

    return this.catalog.listOperational().map((m) => ({
      id: `catalog:${m.providerId}:${m.modelId}`,
      provider: toPrismaProviderType(m.providerId),
      model: m.modelId,
      inputPricePerMillionMicroUsd: BigInt(
        Math.round(m.inputPricePerMillionTokens * 1_000_000)
      ).toString(),
      outputPricePerMillionMicroUsd: BigInt(
        Math.round(m.outputPricePerMillionTokens * 1_000_000)
      ).toString(),
      cachedInputPricePerMillionMicroUsd: "0",
      currency: "USD",
      version: "catalog-v1",
      effectiveFrom: new Date(0),
      isActive: true,
    }));
  }
}
