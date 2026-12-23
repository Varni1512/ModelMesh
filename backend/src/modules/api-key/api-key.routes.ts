import { type NextFunction, type Request, type Response, Router } from "express";
import { requirePermission } from "../auth/auth.middleware.js";
import type { ApiKeyController } from "./api-key.controller.js";

export interface ApiKeyRouterOptions {
  apiKeyController: ApiKeyController;
  dashboardAuthMiddleware: (
    req: Request,
    res: Response,
    next: NextFunction
  ) => Promise<void>;
}

export function createApiKeyRouter(options: ApiKeyRouterOptions): Router {
  const router = Router();

  router.use(options.dashboardAuthMiddleware);

  router.post("/", requirePermission("keys:write"), options.apiKeyController.create);
  router.get("/", requirePermission("keys:read"), options.apiKeyController.list);
  router.get("/:id", requirePermission("keys:read"), options.apiKeyController.getById);
  router.patch("/:id", requirePermission("keys:write"), options.apiKeyController.updateName);
  router.post("/:id/rotate", requirePermission("keys:write"), options.apiKeyController.rotate);
  router.post("/:id/revoke", requirePermission("keys:write"), options.apiKeyController.revoke);
  router.delete("/:id/permanent", requirePermission("keys:write"), options.apiKeyController.deletePermanently);
  router.delete("/:id", requirePermission("keys:write"), options.apiKeyController.revoke);

  return router;
}
