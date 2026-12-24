import { type NextFunction, type Request, type Response, Router } from "express";
import { requirePermission } from "../auth/auth.middleware.js";
import type { ProviderConfigController } from "./provider-config.controller.js";

export interface ProviderConfigRouterOptions {
  providerConfigController: ProviderConfigController;
  dashboardAuthMiddleware: (
    req: Request,
    res: Response,
    next: NextFunction
  ) => Promise<void>;
}

export function createProviderConfigRouter(
  options: ProviderConfigRouterOptions
): Router {
  const router = Router();
  const c = options.providerConfigController;

  router.use(options.dashboardAuthMiddleware);

  router.get("/catalog", requirePermission("provider_configs:read"), c.getCatalog);
  router.get("/discovered", requirePermission("provider_configs:read"), c.getDiscovered);
  router.post(
    "/:provider/discover",
    requirePermission("provider_configs:write"),
    c.refreshDiscovery
  );
  router.patch(
    "/:provider/models/:modelId",
    requirePermission("provider_configs:write"),
    c.updateDiscoveredModel
  );
  router.get("/", requirePermission("provider_configs:read"), c.list);
  router.get("/:provider", requirePermission("provider_configs:read"), c.getOne);
  router.post(
    "/:provider/credentials",
    requirePermission("provider_configs:write"),
    c.setCredentials
  );
  router.post(
    "/:provider/credentials/rotate",
    requirePermission("provider_configs:write"),
    c.rotateCredentials
  );
  router.post(
    "/:provider/validate",
    requirePermission("provider_configs:write"),
    c.validateCredentials
  );
  router.patch(
    "/:provider",
    requirePermission("provider_configs:write"),
    c.updateConfig
  );
  router.delete(
    "/:provider/credentials",
    requirePermission("provider_configs:write"),
    c.deleteCredentials
  );

  return router;
}
