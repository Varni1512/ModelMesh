import type { Request, Response } from "express";
import { z } from "zod";
import { UnauthorizedError, ValidationError } from "../../utils/errors.js";
import type { AuthenticatedDashboardContext } from "../auth/auth.types.js";
import type { TenantRepository } from "../tenant/tenant.repository.js";
import type { ApiKeyService } from "./api-key.service.js";

import {
  allowedModelsSchema,
  apiKeyRoutingStrategySchema,
} from "./api-key.service.js";

const createKeyBodySchema = z.object({
  name: z.string().trim().min(1, "API key name is required.").max(120),
  environment: z.enum(["live", "dev"]).optional(),
  allowedModels: allowedModelsSchema.nullable().optional(),
  defaultRoutingStrategy: apiKeyRoutingStrategySchema.optional().default("balanced"),
  expiresAt: z.string().datetime().nullable().optional(),
});

const updateKeyBodySchema = z
  .object({
    name: z.string().trim().min(1, "API key name is required.").max(120).optional(),
    allowedModels: allowedModelsSchema.optional(),
    defaultRoutingStrategy: apiKeyRoutingStrategySchema.optional(),
  })
  .refine(
    (d) =>
      d.name !== undefined ||
      d.allowedModels !== undefined ||
      d.defaultRoutingStrategy !== undefined,
    {
      message:
        "Provide name, allowedModels, or defaultRoutingStrategy to update.",
    }
  );

function requireDashboardAuth(res: Response): AuthenticatedDashboardContext {
  const auth = res.locals.auth as AuthenticatedDashboardContext | undefined;
  if (!auth || auth.authenticationType !== "jwt") {
    throw new UnauthorizedError("Dashboard authentication required.");
  }
  return auth;
}

export class ApiKeyController {
  constructor(
    private readonly apiKeyService: ApiKeyService,
    private readonly tenantRepository?: TenantRepository
  ) {}

  private async resolveTenantMode(
    tenantId: string
  ): Promise<"BYOK" | "MANAGED" | undefined> {
    if (!this.tenantRepository) return undefined;
    const tenant = await this.tenantRepository.findById(tenantId);
    return tenant?.accountMode ?? undefined;
  }

  public create = async (req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const parsed = createKeyBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid API key request.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "body",
          message: i.message,
        }))
      );
    }

    const mode = (await this.resolveTenantMode(auth.tenantId)) ?? "MANAGED";

    const result = await this.apiKeyService.createApiKey({
      tenantId: auth.tenantId,
      name: parsed.data.name,
      environment: parsed.data.environment,
      allowedModels: parsed.data.allowedModels ?? null,
      defaultRoutingStrategy: parsed.data.defaultRoutingStrategy,
      mode,
      expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
    });

    res.status(201).json({
      success: true,
      data: result,
    });
  };

  public list = async (_req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const mode = await this.resolveTenantMode(auth.tenantId);
    const keys = await this.apiKeyService.listKeysByTenant(auth.tenantId, mode);

    res.status(200).json({
      success: true,
      data: { keys },
    });
  };

  public getById = async (req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const id = String(req.params.id ?? "");
    const apiKey = await this.apiKeyService.getKeyMetadata(id, auth.tenantId);

    res.status(200).json({
      success: true,
      data: { apiKey },
    });
  };

  public updateName = async (req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const id = String(req.params.id ?? "");
    const parsed = updateKeyBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid API key update payload.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "body",
          message: i.message,
        }))
      );
    }

    const apiKey = await this.apiKeyService.updateKey(id, auth.tenantId, {
      name: parsed.data.name,
      allowedModels: parsed.data.allowedModels,
      defaultRoutingStrategy: parsed.data.defaultRoutingStrategy,
    });

    res.status(200).json({
      success: true,
      data: { apiKey },
    });
  };

  public rotate = async (req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const id = String(req.params.id ?? "");
    const result = await this.apiKeyService.rotateKey(id, auth.tenantId);

    res.status(200).json({
      success: true,
      data: result,
    });
  };

  public revoke = async (req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const id = String(req.params.id ?? "");
    const apiKey = await this.apiKeyService.revokeKey(id, auth.tenantId);

    res.status(200).json({
      success: true,
      data: { apiKey },
    });
  };

  public deletePermanently = async (
    req: Request,
    res: Response
  ): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const id = String(req.params.id ?? "");
    const apiKey = await this.apiKeyService.deleteKeyPermanently(
      id,
      auth.tenantId
    );

    res.status(200).json({
      success: true,
      data: {
        deleted: true,
        apiKey,
      },
    });
  };
}
