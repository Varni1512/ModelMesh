import { type NextFunction, type Request, type Response, Router } from "express";
import { requirePermission } from "../auth/auth.middleware.js";
import type { BillingController } from "./billing.controller.js";

export interface BillingRouterOptions {
  billingController: BillingController;
  dashboardAuthMiddleware: (
    req: Request,
    res: Response,
    next: NextFunction
  ) => Promise<void>;
}

/**
 * Free Beta billing & usage analytics routes.
 * Payment webhooks, wallet top-ups, and paid subscription checkouts are disabled.
 */
export function createBillingRouter(options: BillingRouterOptions): Router {
  const router = Router();
  const c = options.billingController;

  // Public Free Beta catalog & pricing reference
  router.get("/pricing", c.listPricing);
  router.get("/plans", c.listPlans);

  // Authenticated tenant usage analytics & Free Beta status
  router.use(options.dashboardAuthMiddleware);

  router.get("/wallet", requirePermission("billing:read"), c.getWallet);
  router.get("/subscription", requirePermission("billing:read"), c.getSubscription);
  router.get("/usage", requirePermission("billing:read"), c.getUsageRecords);
  router.get("/summary", requirePermission("billing:read"), c.getUsageSummary);
  router.get("/quota", requirePermission("billing:read"), c.getManagedQuota);

  return router;
}
