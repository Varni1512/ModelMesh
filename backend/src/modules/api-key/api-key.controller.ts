import type { Request, Response } from "express";
import { z } from "zod";
import { UnauthorizedError, ValidationError } from "../../utils/errors.js";
import type { AuthenticatedDashboardContext } from "../auth/auth.types.js";
import type { ApiKeyService } from "./api-key.service.js";

const createKeyBodySchema = z.object({
  name: z.string().trim().min(1, "API key name is required.").max(120),
  environment: z.enum(["live", "dev"]).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});

const updateKeyBodySchema = z.object({
  name: z.string().trim().min(1, "API key name is required.").max(120),
});

function requireDashboardAuth(res: Response): AuthenticatedDashboardContext {
  const auth = res.locals.auth as AuthenticatedDashboardContext | undefined;
  if (!auth || auth.authenticationType !== "jwt") {
    throw new UnauthorizedError("Dashboard authentication required.");
  }
  return auth;
}

export class ApiKeyController {
  constructor(private readonly apiKeyService: ApiKeyService) {}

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

    const result = await this.apiKeyService.createApiKey({
      tenantId: auth.tenantId,
      name: parsed.data.name,
      environment: parsed.data.environment,
      expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
    });

    res.status(201).json({
      success: true,
      data: result,
    });
  };

  public list = async (_req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const keys = await this.apiKeyService.listKeysByTenant(auth.tenantId);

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

    const apiKey = await this.apiKeyService.updateKeyName(
      id,
      auth.tenantId,
      parsed.data.name
    );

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
}
