import type { PrismaClient, ProviderType } from "@prisma/client";
import { DatabaseUnavailableError } from "../../utils/errors.js";
import type { DatabaseService } from "../database/database.service.js";

export interface ProviderPricingRecord {
  id: string;
  provider: ProviderType;
  model: string;
  inputPricePerMillionMicroUsd: bigint;
  outputPricePerMillionMicroUsd: bigint;
  cachedInputPricePerMillionMicroUsd: bigint;
  currency: string;
  version: string;
  effectiveFrom: Date;
  isActive: boolean;
  createdAt: Date;
}

export class PricingRepository {
  constructor(private readonly databaseService: DatabaseService) {}

  private requireClient(): PrismaClient {
    const client = this.databaseService.getClient();
    if (!client) {
      throw new DatabaseUnavailableError();
    }
    return client;
  }

  public async findActivePricing(
    provider: ProviderType,
    model: string
  ): Promise<ProviderPricingRecord | null> {
    const client = this.databaseService.getClient();
    if (!client) return null;

    return client.providerPricing.findFirst({
      where: { provider, model, isActive: true },
      orderBy: { effectiveFrom: "desc" },
    });
  }

  public async listActivePricing(): Promise<ProviderPricingRecord[]> {
    const client = this.requireClient();
    return client.providerPricing.findMany({
      where: { isActive: true },
      orderBy: [{ provider: "asc" }, { model: "asc" }],
    });
  }

  public async upsertPricing(data: {
    provider: ProviderType;
    model: string;
    inputPricePerMillionMicroUsd: bigint;
    outputPricePerMillionMicroUsd: bigint;
    cachedInputPricePerMillionMicroUsd?: bigint;
    currency?: string;
    version: string;
  }): Promise<ProviderPricingRecord> {
    const client = this.requireClient();
    return client.providerPricing.upsert({
      where: {
        provider_model_version: {
          provider: data.provider,
          model: data.model,
          version: data.version,
        },
      },
      create: {
        provider: data.provider,
        model: data.model,
        inputPricePerMillionMicroUsd: data.inputPricePerMillionMicroUsd,
        outputPricePerMillionMicroUsd: data.outputPricePerMillionMicroUsd,
        cachedInputPricePerMillionMicroUsd:
          data.cachedInputPricePerMillionMicroUsd ?? 0n,
        currency: data.currency ?? "USD",
        version: data.version,
        isActive: true,
      },
      update: {
        inputPricePerMillionMicroUsd: data.inputPricePerMillionMicroUsd,
        outputPricePerMillionMicroUsd: data.outputPricePerMillionMicroUsd,
        cachedInputPricePerMillionMicroUsd:
          data.cachedInputPricePerMillionMicroUsd ?? 0n,
        isActive: true,
      },
    });
  }
}
