import type { ProviderMode, ProviderType } from "@prisma/client";
import type { Request, Response } from "express";
import { z } from "zod";
import { UnauthorizedError, ValidationError } from "../../utils/errors.js";
import type { AuthenticatedDashboardContext } from "../auth/auth.types.js";
import type { TenantRepository } from "../tenant/tenant.repository.js";
import type { ManagedQuotaService } from "../usage/managed-quota.service.js";
import type { UsageService } from "../usage/usage.service.js";
import type { PricingService } from "./pricing.service.js";
import type { SubscriptionService } from "./subscription.service.js";

function formatZodIssues(error: z.ZodError) {
  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "body",
    message: issue.message,
  }));
}

function requireDashboardAuth(res: Response): AuthenticatedDashboardContext {
  const auth = res.locals.auth as AuthenticatedDashboardContext | undefined;
  if (!auth || auth.authenticationType !== "jwt") {
    throw new UnauthorizedError("Dashboard authentication required.");
  }
  return auth;
}

const usageFilterSchema = z.object({
  provider: z.enum(["GROQ", "OPENAI", "GEMINI", "ANTHROPIC"]).optional(),
  model: z.string().trim().min(1).max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export class BillingController {
  constructor(
    private readonly pricingService: PricingService,
    private readonly subscriptionService: SubscriptionService,
    private readonly usageService?: UsageService,
    private readonly managedQuotaService?: ManagedQuotaService,
    private readonly tenantRepository?: TenantRepository
  ) {}

  private async resolveAccountMode(
    tenantId: string
  ): Promise<ProviderMode | undefined> {
    if (!this.tenantRepository) return undefined;
    const tenant = await this.tenantRepository.findById(tenantId);
    return tenant?.accountMode ?? undefined;
  }

  public getWallet = async (_req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    res.status(200).json({
      success: true,
      data: {
        wallet: {
          tenantId: auth.tenantId,
          mode: "FREE_BETA",
          billingEnabled: false,
          paymentRequired: false,
          balanceMicroUsd: "0",
          balanceUsd: "0.000000",
          currency: "USD",
          message:
            "ModelMesh is currently in Free Beta. No credits or payments are required.",
        },
      },
    });
  };

  public listPricing = async (_req: Request, res: Response): Promise<void> => {
    const pricing = await this.pricingService.listActivePricing();
    res.status(200).json({
      success: true,
      data: { pricing },
    });
  };

  public listPlans = async (_req: Request, res: Response): Promise<void> => {
    const plans = await this.subscriptionService.listPlans();
    res.status(200).json({
      success: true,
      data: { plans },
    });
  };

  public getSubscription = async (_req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    res.status(200).json({
      success: true,
      data: {
        subscription: {
          tenantId: auth.tenantId,
          mode: "FREE_BETA",
          planCode: "FREE_BETA",
          planName: "Free Beta",
          status: "ACTIVE",
          paymentRequired: false,
        },
      },
    });
  };

  public getUsageRecords = async (req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    if (!this.usageService) {
      res.status(200).json({ success: true, data: { records: [] } });
      return;
    }

    const parsed = usageFilterSchema.safeParse(req.query);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid usage filter parameters.",
        formatZodIssues(parsed.error)
      );
    }

    const executionMode = await this.resolveAccountMode(auth.tenantId);
    const records = await this.usageService.getTenantUsage(auth.tenantId, {
      provider: parsed.data.provider as ProviderType | undefined,
      model: parsed.data.model,
      executionMode,
      limit: parsed.data.limit,
    });

    const serialized = records.map((r) => ({
      ...r,
      estimatedCost: r.estimatedCost.toString(),
      billableAmountMicroUsd: "0",
      billableAmountUsd: "0.000000",
    }));

    res.status(200).json({
      success: true,
      data: { records: serialized },
    });
  };

  public getUsageSummary = async (_req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    if (!this.usageService) {
      res.status(200).json({ success: true, data: { summary: null } });
      return;
    }

    const executionMode = await this.resolveAccountMode(auth.tenantId);
    const summary = await this.usageService.getTenantUsageSummary(auth.tenantId, {
      executionMode,
    });
    res.status(200).json({
      success: true,
      data: { summary },
    });
  };

  public getManagedQuota = async (_req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    if (!this.managedQuotaService) {
      res.status(200).json({
        success: true,
        data: {
          quota: {
            limit: 15,
            used: 0,
            remaining: 15,
            windowHours: 24,
            resetsAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          },
        },
      });
      return;
    }

    const quota = await this.managedQuotaService.getQuotaStatus(auth.tenantId);
    res.status(200).json({
      success: true,
      data: { quota },
    });
  };
}
