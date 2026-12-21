import type { Request, Response } from "express";
import { UnauthorizedError } from "../../utils/errors.js";
import type { AuthenticatedDashboardContext } from "../auth/auth.types.js";
import {
  type ProviderConfigService,
  toPrismaProviderEnum,
} from "./provider-config.service.js";

function requireDashboardAuth(res: Response): AuthenticatedDashboardContext {
  const auth = res.locals.auth as AuthenticatedDashboardContext | undefined;
  if (!auth || auth.authenticationType !== "jwt") {
    throw new UnauthorizedError("Dashboard authentication required.");
  }
  return auth;
}

export class ProviderConfigController {
  constructor(private readonly providerConfigService: ProviderConfigService) {}

  public list = async (_req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const providers = await this.providerConfigService.listByTenant(
      auth.tenantId
    );
    res.status(200).json({
      success: true,
      data: { providers },
    });
  };

  public getOne = async (req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const provider = toPrismaProviderEnum(String(req.params.provider ?? ""));
    const config = await this.providerConfigService.getByTenantAndProvider(
      auth.tenantId,
      provider
    );
    res.status(200).json({
      success: true,
      data: { provider: config },
    });
  };

  public setCredentials = async (
    req: Request,
    res: Response
  ): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const provider = toPrismaProviderEnum(String(req.params.provider ?? ""));
    const config = await this.providerConfigService.setByokCredentials(
      auth.tenantId,
      provider,
      req.body
    );
    res.status(201).json({
      success: true,
      data: { provider: config },
    });
  };

  public rotateCredentials = async (
    req: Request,
    res: Response
  ): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const provider = toPrismaProviderEnum(String(req.params.provider ?? ""));
    const config = await this.providerConfigService.rotateByokCredentials(
      auth.tenantId,
      provider,
      req.body
    );
    res.status(200).json({
      success: true,
      data: { provider: config },
    });
  };

  public validateCredentials = async (
    req: Request,
    res: Response
  ): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const provider = toPrismaProviderEnum(String(req.params.provider ?? ""));
    const config = await this.providerConfigService.validateCredentials(
      auth.tenantId,
      provider
    );
    res.status(200).json({
      success: true,
      data: { provider: config },
    });
  };

  public updateConfig = async (req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const provider = toPrismaProviderEnum(String(req.params.provider ?? ""));
    const config = await this.providerConfigService.updateConfig(
      auth.tenantId,
      provider,
      req.body
    );
    res.status(200).json({
      success: true,
      data: { provider: config },
    });
  };

  public deleteCredentials = async (
    req: Request,
    res: Response
  ): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const provider = toPrismaProviderEnum(String(req.params.provider ?? ""));
    const config = await this.providerConfigService.revokeByokCredentials(
      auth.tenantId,
      provider
    );
    res.status(200).json({
      success: true,
      data: { provider: config },
    });
  };
}
