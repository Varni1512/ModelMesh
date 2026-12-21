import type { BillingPlan } from "@prisma/client";
import { NotFoundError, ValidationError } from "../../utils/errors.js";
import {
  microUsdToUsdString,
  type SafeBillingPlan,
  type SafeSubscription,
} from "./billing.types.js";
import { PlanRepository, type SubscriptionWithPlan } from "./plan.repository.js";
import type { WalletService } from "./wallet.service.js";

export class SubscriptionService {
  constructor(
    private readonly planRepository: PlanRepository,
    private readonly walletService?: WalletService
  ) {}

  async listPlans(): Promise<SafeBillingPlan[]> {
    const plans = await this.planRepository.listActivePlans();
    return plans.map((plan) => this.toSafePlan(plan));
  }

  async getCurrentSubscription(tenantId: string): Promise<SafeSubscription | null> {
    const sub = await this.planRepository.getActiveSubscription(tenantId);
    return sub ? this.toSafeSubscription(sub) : null;
  }

  async subscribeToPlan(tenantId: string, planCode: string): Promise<SafeSubscription> {
    const plan = await this.planRepository.findPlanByCode(planCode.trim().toUpperCase());
    if (!plan || !plan.isActive) {
      throw new NotFoundError(`Billing plan '${planCode}' was not found or is inactive.`);
    }

    const now = new Date();
    const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const subscription = await this.planRepository.createSubscription({
      tenantId,
      planId: plan.id,
      status: "ACTIVE",
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
    });

    if (this.walletService && plan.includedCreditsMicroUsd > 0n) {
      await this.walletService.creditWallet({
        tenantId,
        type: "SUBSCRIPTION_CREDIT",
        amountMicroUsd: plan.includedCreditsMicroUsd,
        idempotencyKey: `sub_credit:${subscription.id}`,
        referenceId: subscription.id,
        metadata: {
          planCode: plan.code,
          planName: plan.name,
        },
      });
    }

    return this.toSafeSubscription(subscription);
  }

  async cancelSubscription(
    tenantId: string,
    immediate = false
  ): Promise<SafeSubscription> {
    const current = await this.planRepository.getActiveSubscription(tenantId);
    if (!current) {
      throw new NotFoundError("No active subscription found for this tenant.");
    }

    if (current.status === "CANCELED") {
      throw new ValidationError("Subscription is already canceled.");
    }

    const updated = await this.planRepository.cancelSubscription(
      tenantId,
      current.id,
      immediate
    );

    if (!updated) {
      throw new NotFoundError("Subscription not found.");
    }

    return this.toSafeSubscription(updated);
  }

  toSafePlan(plan: BillingPlan): SafeBillingPlan {
    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      monthlyPriceMicroUsd: plan.monthlyPriceMicroUsd.toString(),
      monthlyPriceUsd: microUsdToUsdString(plan.monthlyPriceMicroUsd),
      includedCreditsMicroUsd: plan.includedCreditsMicroUsd.toString(),
      includedCreditsUsd: microUsdToUsdString(plan.includedCreditsMicroUsd),
      requestsPerMinute: plan.requestsPerMinute,
      features: plan.features,
      isActive: plan.isActive,
    };
  }

  toSafeSubscription(sub: SubscriptionWithPlan): SafeSubscription {
    return {
      id: sub.id,
      tenantId: sub.tenantId,
      planId: sub.planId,
      planCode: sub.plan.code,
      planName: sub.plan.name,
      status: sub.status,
      currentPeriodStart: sub.currentPeriodStart,
      currentPeriodEnd: sub.currentPeriodEnd,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      canceledAt: sub.canceledAt,
      createdAt: sub.createdAt,
    };
  }
}
