import { PrismaClient, SubscriptionStatus } from "@prisma/client";
import type { BillingPlan, Prisma, Subscription } from "@prisma/client";
import {
  type PrismaClientSource,
  resolvePrismaClient,
} from "./billing.types.js";

export type SubscriptionWithPlan = Subscription & {
  plan: BillingPlan;
};

export interface UpsertBillingPlanInput {
  code: string;
  name: string;
  monthlyPriceMicroUsd: bigint;
  includedCreditsMicroUsd: bigint;
  requestsPerMinute: number;
  features: Prisma.InputJsonValue;
  isActive?: boolean;
}

export class PlanRepository {
  constructor(private readonly db: PrismaClientSource) {}

  private get prisma(): PrismaClient {
    return resolvePrismaClient(this.db);
  }

  async listActivePlans(): Promise<BillingPlan[]> {
    return this.prisma.billingPlan.findMany({
      where: { isActive: true },
      orderBy: { monthlyPriceMicroUsd: "asc" },
    });
  }

  async findPlanByCode(code: string): Promise<BillingPlan | null> {
    return this.prisma.billingPlan.findUnique({
      where: { code },
    });
  }

  async findPlanById(id: string): Promise<BillingPlan | null> {
    return this.prisma.billingPlan.findUnique({
      where: { id },
    });
  }

  async upsertPlan(input: UpsertBillingPlanInput): Promise<BillingPlan> {
    return this.prisma.billingPlan.upsert({
      where: { code: input.code },
      update: {
        name: input.name,
        monthlyPriceMicroUsd: input.monthlyPriceMicroUsd,
        includedCreditsMicroUsd: input.includedCreditsMicroUsd,
        requestsPerMinute: input.requestsPerMinute,
        features: input.features,
        isActive: input.isActive ?? true,
      },
      create: {
        code: input.code,
        name: input.name,
        monthlyPriceMicroUsd: input.monthlyPriceMicroUsd,
        includedCreditsMicroUsd: input.includedCreditsMicroUsd,
        requestsPerMinute: input.requestsPerMinute,
        features: input.features,
        isActive: input.isActive ?? true,
      },
    });
  }

  async getActiveSubscription(tenantId: string): Promise<SubscriptionWithPlan | null> {
    return this.prisma.subscription.findFirst({
      where: {
        tenantId,
        status: SubscriptionStatus.ACTIVE,
      },
      include: { plan: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async createSubscription(input: {
    tenantId: string;
    planId: string;
    status?: SubscriptionStatus;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    externalSubscriptionId?: string | null;
  }): Promise<SubscriptionWithPlan> {
    return this.prisma.$transaction(async (tx) => {
      // Cancel any existing active subscriptions for this tenant
      await tx.subscription.updateMany({
        where: {
          tenantId: input.tenantId,
          status: SubscriptionStatus.ACTIVE,
        },
        data: {
          status: SubscriptionStatus.CANCELED,
          canceledAt: new Date(),
        },
      });

      return tx.subscription.create({
        data: {
          tenantId: input.tenantId,
          planId: input.planId,
          status: input.status ?? SubscriptionStatus.ACTIVE,
          currentPeriodStart: input.currentPeriodStart,
          currentPeriodEnd: input.currentPeriodEnd,
          externalSubscriptionId: input.externalSubscriptionId ?? null,
        },
        include: { plan: true },
      });
    });
  }

  async cancelSubscription(
    tenantId: string,
    subscriptionId: string,
    immediate: boolean
  ): Promise<SubscriptionWithPlan | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.subscription.findFirst({
        where: { id: subscriptionId, tenantId },
      });

      if (!existing) {
        return null;
      }

      return tx.subscription.update({
        where: { id: existing.id },
        data: immediate
          ? {
              status: SubscriptionStatus.CANCELED,
              cancelAtPeriodEnd: false,
              canceledAt: new Date(),
            }
          : {
              cancelAtPeriodEnd: true,
              canceledAt: new Date(),
            },
        include: { plan: true },
      });
    });
  }
}
