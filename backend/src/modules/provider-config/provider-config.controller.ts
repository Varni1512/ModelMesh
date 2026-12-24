import type { Request, Response } from "express";
import { isProviderConfigured } from "../../config/providers.js";
import { createDefaultModelCatalog } from "../../services/routing/model.catalog.js";
import type { ProviderId } from "../../types/llm.types.js";
import { ForbiddenError, UnauthorizedError } from "../../utils/errors.js";
import type { AuthenticatedDashboardContext } from "../auth/auth.types.js";
import type { ModelDiscoveryService } from "../discovery/model-discovery.service.js";
import type { TenantRepository } from "../tenant/tenant.repository.js";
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

const PROVIDER_DISPLAY_NAMES: Record<ProviderId, string> = {
  groq: "Groq",
  gemini: "Google Gemini",
  openai: "OpenAI",
  anthropic: "Anthropic",
};

export class ProviderConfigController {
  constructor(
    private readonly providerConfigService: ProviderConfigService,
    private readonly tenantRepository?: TenantRepository,
    private readonly modelDiscoveryService?: ModelDiscoveryService
  ) {}

  public getCatalog = async (_req: Request, res: Response): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const [tenant, tenantConfigs] = await Promise.all([
      this.tenantRepository ? this.tenantRepository.findById(auth.tenantId) : null,
      this.providerConfigService.listByTenant(auth.tenantId),
    ]);

    const accountMode = tenant?.accountMode ?? null;
    const catalog = createDefaultModelCatalog();
    const providerIds: ProviderId[] = ["groq", "gemini", "openai", "anthropic"];

    const operationalProviders = providerIds.filter((providerId) => {
      const config = tenantConfigs.find(
        (c) => c.provider.toLowerCase() === providerId
      );
      const isManagedAllowed = providerId === "groq" || providerId === "gemini";
      const adminConfigured =
        isManagedAllowed && isProviderConfigured(providerId);
      const byokOperational = Boolean(
        config &&
          config.hasCredentials &&
          config.mode === "BYOK" &&
          config.status === "ACTIVE" &&
          config.credentialStatus === "VALID"
      );
      return accountMode === "MANAGED"
        ? adminConfigured
        : accountMode === "BYOK"
        ? byokOperational
        : false;
    });

    const discoveredResult =
      this.modelDiscoveryService && accountMode && operationalProviders.length > 0
        ? await this.modelDiscoveryService.getDiscoveredCatalog({
            mode: accountMode,
            tenantId: auth.tenantId,
            providers: operationalProviders,
            refreshIfStale: true,
          })
        : { models: [], syncStates: [] };

    const providers = providerIds.map((providerId) => {
      const config = tenantConfigs.find(
        (c) => c.provider.toLowerCase() === providerId
      );
      const isManagedAllowed = providerId === "groq" || providerId === "gemini";
      const adminConfigured = isManagedAllowed && isProviderConfigured(providerId);

      const byokOperational = Boolean(
        config &&
          config.hasCredentials &&
          config.mode === "BYOK" &&
          config.status === "ACTIVE" &&
          config.credentialStatus === "VALID"
      );

      const operational = operationalProviders.includes(providerId);

      const discoveredForProvider = discoveredResult.models.filter(
        (m) => m.provider === providerId && m.eligible
      );

      const models =
        discoveredForProvider.length > 0
          ? discoveredForProvider.map((m) => ({
              modelId: m.modelId,
              displayName: m.displayName,
              maxContextWindow: m.contextWindow,
              maxOutputTokens: m.maxOutputTokens,
              capabilities: m.capabilities,
              availabilityStatus: m.availabilityStatus,
              freeTierStatus: m.freeTierStatus,
            }))
          : catalog
              .findByProvider(providerId)
              .filter((m) => m.operational)
              .map((m) => ({
                modelId: m.modelId,
                displayName: m.displayName,
                maxContextWindow: m.maxContextWindow,
                maxOutputTokens: m.maxOutputTokens,
                capabilities: m.capabilities,
              }));

      return {
        provider: providerId,
        displayName: PROVIDER_DISPLAY_NAMES[providerId],
        operational,
        availableInManaged: adminConfigured,
        hasCredentials: config?.hasCredentials ?? false,
        credentialStatus: config?.credentialStatus ?? "NOT_CONFIGURED",
        status: config?.status ?? "ACTIVE",
        models,
      };
    });

    res.status(200).json({
      success: true,
      data: {
        accountMode,
        providers,
      },
    });
  };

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

  public getDiscovered = async (
    _req: Request,
    res: Response
  ): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const tenant = this.tenantRepository
      ? await this.tenantRepository.findById(auth.tenantId)
      : null;
    const mode = tenant?.accountMode ?? "MANAGED";
    const providers: ProviderId[] =
      mode === "MANAGED"
        ? (["groq", "gemini"] as ProviderId[]).filter((p) =>
            isProviderConfigured(p)
          )
        : ["groq", "gemini", "openai", "anthropic"];

    const result = this.modelDiscoveryService
      ? await this.modelDiscoveryService.getDiscoveredCatalog({
          mode,
          tenantId: auth.tenantId,
          providers,
          refreshIfStale: true,
        })
      : { models: [], syncStates: [] };

    res.status(200).json({
      success: true,
      data: {
        mode,
        ...result,
      },
    });
  };

  public refreshDiscovery = async (
    req: Request,
    res: Response
  ): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const providerEnum = toPrismaProviderEnum(
      String(req.params.provider ?? "")
    );
    const provider = providerEnum.toLowerCase() as ProviderId;
    const tenant = this.tenantRepository
      ? await this.tenantRepository.findById(auth.tenantId)
      : null;
    const mode = tenant?.accountMode ?? "MANAGED";

    if (
      mode === "MANAGED" &&
      ((provider !== "groq" && provider !== "gemini") ||
        !isProviderConfigured(provider))
    ) {
      throw new ForbiddenError(
        `Provider '${provider}' is not enabled for Managed mode.`
      );
    }

    if (this.modelDiscoveryService) {
      await this.modelDiscoveryService.refreshProvider({
        mode,
        tenantId: auth.tenantId,
        provider,
        force: true,
      });
    }

    const result = this.modelDiscoveryService
      ? await this.modelDiscoveryService.getDiscoveredCatalog({
          mode,
          tenantId: auth.tenantId,
          providers: [provider],
        })
      : { models: [], syncStates: [] };

    res.status(200).json({
      success: true,
      data: {
        mode,
        provider,
        ...result,
      },
    });
  };

  public updateDiscoveredModel = async (
    req: Request,
    res: Response
  ): Promise<void> => {
    const auth = requireDashboardAuth(res);
    const providerEnum = toPrismaProviderEnum(
      String(req.params.provider ?? "")
    );
    const provider = providerEnum.toLowerCase() as ProviderId;
    const modelId = decodeURIComponent(String(req.params.modelId ?? ""));
    const tenant = this.tenantRepository
      ? await this.tenantRepository.findById(auth.tenantId)
      : null;
    const mode = tenant?.accountMode ?? "MANAGED";

    if (mode === "MANAGED") {
      throw new ForbiddenError(
        "Only platform administrators can modify Managed model configurations."
      );
    }

    if (this.modelDiscoveryService) {
      if (typeof req.body?.disabled === "boolean") {
        await this.modelDiscoveryService.setModelDisabled({
          mode,
          tenantId: auth.tenantId,
          provider,
          modelId,
          disabled: req.body.disabled,
        });
      }
      if (
        typeof req.body?.preferenceScore === "number" &&
        Number.isFinite(req.body.preferenceScore)
      ) {
        await this.modelDiscoveryService.setModelPreference({
          mode,
          tenantId: auth.tenantId,
          provider,
          modelId,
          preferenceScore: Math.round(req.body.preferenceScore),
        });
      }
    }

    res.status(200).json({
      success: true,
      data: { updated: true, provider, modelId },
    });
  };
}
