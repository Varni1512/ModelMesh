import type { ProviderType } from "@prisma/client";
import type { ProviderId } from "../../types/llm.types.js";
import type { UsageRepository } from "./usage.repository.js";
import type {
  RecordUsageInput,
  UsageFilterOptions,
  UsageRecordEntry,
  UsageSummary,
} from "./usage.types.js";

export function toPrismaProviderType(provider: ProviderId | string): ProviderType {
  switch (provider.toLowerCase()) {
    case "groq":
      return "GROQ";
    case "openai":
      return "OPENAI";
    case "gemini":
      return "GEMINI";
    case "anthropic":
      return "ANTHROPIC";
    default:
      return "GROQ";
  }
}

export class UsageService {
  constructor(private readonly usageRepository: UsageRepository) {}

  public async recordUsage(input: RecordUsageInput): Promise<UsageRecordEntry> {
    return this.usageRepository.record(input);
  }

  /**
   * Records usage without throwing on persistence failure so non-critical
   * database outages do not corrupt successful LLM responses.
   */
  public async recordUsageSafely(input: RecordUsageInput): Promise<void> {
    try {
      await this.usageRepository.record(input);
    } catch (error) {
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          event: "usage.persistence_failed",
          tenantId: input.tenantId,
          requestId: input.requestId,
          provider: input.provider,
          message:
            error instanceof Error
              ? error.message
              : "Failed to persist usage record",
        })
      );
    }
  }

  public async getTenantUsage(
    tenantId: string,
    filters: UsageFilterOptions = {}
  ): Promise<UsageRecordEntry[]> {
    return this.usageRepository.findByTenant(tenantId, filters);
  }

  public async getTenantUsageSummary(
    tenantId: string,
    filters: UsageFilterOptions = {}
  ): Promise<UsageSummary> {
    return this.usageRepository.summarizeByTenant(tenantId, filters);
  }

  public async countManagedRequestsSince(
    tenantId: string,
    since: Date
  ): Promise<number> {
    try {
      return await this.usageRepository.countManagedRequestsSince(tenantId, since);
    } catch {
      return 0;
    }
  }
}
