import { Prisma, type PrismaClient } from "@prisma/client";
import { DatabaseUnavailableError } from "../../utils/errors.js";
import { microUsdToUsdString } from "../billing/billing.types.js";
import type { DatabaseService } from "../database/database.service.js";
import type {
  RecordUsageInput,
  UsageFilterOptions,
  UsageRecordEntry,
  UsageSummary,
} from "./usage.types.js";

export class UsageRepository {
  constructor(private readonly databaseService: DatabaseService) {}

  private requireClient(): PrismaClient {
    const client = this.databaseService.getClient();
    if (!client) {
      throw new DatabaseUnavailableError();
    }
    return client;
  }

  public async record(input: RecordUsageInput): Promise<UsageRecordEntry> {
    const client = this.requireClient();

    if (input.apiKeyId && client.apiKey?.findFirst) {
      const ownedKey = await client.apiKey.findFirst({
        where: { id: input.apiKeyId, tenantId: input.tenantId },
        select: { id: true },
      });
      if (!ownedKey) {
        throw new Error(
          "Cross-tenant API key association rejected for usage record."
        );
      }
    }

    const inputTokens = Math.max(0, input.inputTokens ?? 0);
    const outputTokens = Math.max(0, input.outputTokens ?? 0);
    const cachedInputTokens = Math.max(0, input.cachedInputTokens ?? 0);
    const totalTokens = Math.max(
      0,
      input.totalTokens ?? inputTokens + outputTokens
    );

    const decimalCost =
      input.estimatedCost instanceof Prisma.Decimal
        ? input.estimatedCost
        : new Prisma.Decimal(input.estimatedCost);

    return client.usageRecord.create({
      data: {
        tenantId: input.tenantId,
        apiKeyId: input.apiKeyId ?? null,
        provider: input.provider,
        model: input.model,
        routingStrategy: input.routingStrategy,
        executionMode: input.executionMode,
        inputTokens,
        outputTokens,
        cachedInputTokens,
        totalTokens,
        estimatedCost: decimalCost,
        pricingVersion: input.pricingVersion ?? null,
        billableAmountMicroUsd: input.billableAmountMicroUsd ?? 0n,
        currency: input.currency ?? "USD",
        billingStatus: input.billingStatus ?? "NOT_APPLICABLE",
        walletTransactionId: input.walletTransactionId ?? null,
        latencyMs: Math.max(0, Math.round(input.latencyMs)),
        cacheHit: input.cacheHit ?? false,
        fallbackUsed: input.fallbackUsed ?? false,
        attemptCount: Math.max(1, input.attemptCount ?? 1),
        status: input.status,
        errorCode: input.errorCode ?? null,
        requestId: input.requestId,
      },
    });
  }

  private buildWhereClause(
    tenantId: string,
    filters: UsageFilterOptions = {}
  ): Prisma.UsageRecordWhereInput {
    const createdAtFilter: Prisma.DateTimeFilter = {};
    if (filters.startDate) {
      createdAtFilter.gte = filters.startDate;
    }
    if (filters.endDate) {
      createdAtFilter.lte = filters.endDate;
    }

    return {
      tenantId,
      ...(filters.provider ? { provider: filters.provider } : {}),
      ...(filters.model ? { model: filters.model } : {}),
      ...(filters.executionMode
        ? { executionMode: filters.executionMode }
        : {}),
      ...(filters.startDate || filters.endDate
        ? { createdAt: createdAtFilter }
        : {}),
    };
  }

  public async findByTenant(
    tenantId: string,
    filters: UsageFilterOptions = {}
  ): Promise<UsageRecordEntry[]> {
    const client = this.requireClient();
    const safeLimit = Math.min(Math.max(1, filters.limit ?? 100), 500);
    return client.usageRecord.findMany({
      where: this.buildWhereClause(tenantId, filters),
      orderBy: { createdAt: "desc" },
      take: safeLimit,
    });
  }

  public async summarizeByTenant(
    tenantId: string,
    filters: UsageFilterOptions = {}
  ): Promise<UsageSummary> {
    const client = this.requireClient();
    const where = this.buildWhereClause(tenantId, filters);

    const [aggregate, successCount, cacheHitCount] = await Promise.all([
      client.usageRecord.aggregate({
        where,
        _count: { _all: true },
        _sum: {
          inputTokens: true,
          outputTokens: true,
          totalTokens: true,
          estimatedCost: true,
          billableAmountMicroUsd: true,
        },
      }),
      client.usageRecord.count({
        where: { ...where, status: "SUCCESS" },
      }),
      client.usageRecord.count({
        where: { ...where, cacheHit: true },
      }),
    ]);

    const totalRequests = aggregate._count._all;
    const totalEstimatedCost = aggregate._sum.estimatedCost
      ? aggregate._sum.estimatedCost.toFixed(8)
      : "0.00000000";
    const totalBillableMicroUsd =
      aggregate._sum.billableAmountMicroUsd ?? 0n;

    return {
      tenantId,
      totalRequests,
      successfulRequests: successCount,
      failedRequests: Math.max(0, totalRequests - successCount),
      cacheHits: cacheHitCount,
      totalInputTokens: aggregate._sum.inputTokens ?? 0,
      totalOutputTokens: aggregate._sum.outputTokens ?? 0,
      totalTokens: aggregate._sum.totalTokens ?? 0,
      totalEstimatedCost,
      totalBillableAmountMicroUsd: totalBillableMicroUsd.toString(),
      totalBillableAmountUsd: microUsdToUsdString(totalBillableMicroUsd),
    };
  }

  public async countManagedRequestsSince(
    tenantId: string,
    since: Date
  ): Promise<number> {
    const client = this.requireClient();
    return client.usageRecord.count({
      where: {
        tenantId,
        executionMode: "MANAGED",
        cacheHit: false,
        createdAt: { gte: since },
      },
    });
  }

  public async countManagedSuccessSince(
    tenantId: string,
    since: Date
  ): Promise<number> {
    const client = this.requireClient();
    return client.usageRecord.count({
      where: {
        tenantId,
        executionMode: "MANAGED",
        status: "SUCCESS",
        createdAt: { gte: since },
      },
    });
  }
}
