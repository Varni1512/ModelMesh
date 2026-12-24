import type {
  FreeTierStatus,
  ModelAvailabilityStatus,
  ProviderMode,
  ProviderType,
} from "@prisma/client";
import type { DatabaseService } from "../database/database.service.js";
import type { RedisManager } from "../redis/redis.manager.js";
import type { ProviderConfigService } from "../provider-config/provider-config.service.js";
import type { ProviderFactory } from "../../services/providers/provider-factory.js";
import type { ProviderRegistry } from "../../services/providers/provider-registry.js";
import type { DiscoveredProviderModel } from "../../services/providers/interfaces/llm-provider.interface.js";
import { createDefaultModelCatalog } from "../../services/routing/model.catalog.js";
import type { ModelCapability } from "../../services/routing/routing.types.js";
import type { ProviderId } from "../../types/llm.types.js";

export interface DiscoveredModelDto {
  id?: string;
  scopeKey: string;
  provider: ProviderId;
  modelId: string;
  displayName: string;
  capabilities: ModelCapability[];
  inputModalities: string[];
  outputModalities: string[];
  contextWindow: number;
  maxOutputTokens: number;
  supportsStreaming: boolean;
  supportsToolCalling: boolean;
  lifecycleStatus: string;
  availabilityStatus: ModelAvailabilityStatus;
  freeTierStatus: FreeTierStatus;
  inputPricePerMillion: number | null;
  outputPricePerMillion: number | null;
  disabled: boolean;
  preferenceScore: number;
  eligible: boolean;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  discoveredAt: string;
  cooldownUntil: string | null;
}

export interface DiscoverySyncStateDto {
  provider: ProviderId;
  lastAttemptAt: string;
  lastSuccessAt: string | null;
  freshnessStatus: "FRESH" | "STALE" | "FAILED" | "UNSYNCED";
  modelCount: number;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
}

export interface ModelDiscoveryServiceOptions {
  databaseService: DatabaseService;
  redisManager?: RedisManager;
  providerRegistry: ProviderRegistry;
  providerFactory: ProviderFactory;
  providerConfigService?: ProviderConfigService;
  ttlSeconds?: number;
}

function toPrismaProvider(p: ProviderId): ProviderType {
  return p.toUpperCase() as ProviderType;
}

function fromPrismaProvider(p: ProviderType): ProviderId {
  return p.toLowerCase() as ProviderId;
}

export function buildDiscoveryScopeKey(
  mode: "BYOK" | "MANAGED",
  tenantId?: string | null
): string {
  if (mode === "BYOK" && tenantId) {
    return `BYOK:${tenantId}`;
  }
  return "MANAGED";
}

function isEligibleModel(row: {
  disabled: boolean;
  lifecycleStatus: string;
  availabilityStatus: ModelAvailabilityStatus;
  cooldownUntil: Date | null;
}): boolean {
  if (row.disabled) return false;
  if (row.lifecycleStatus === "DEPRECATED") return false;
  if (
    row.availabilityStatus === "UNAVAILABLE" ||
    row.availabilityStatus === "DEPRECATED" ||
    row.availabilityStatus === "QUOTA_EXHAUSTED"
  ) {
    return false;
  }
  if (
    row.availabilityStatus === "RATE_LIMITED" &&
    row.cooldownUntil &&
    row.cooldownUntil.getTime() > Date.now()
  ) {
    return false;
  }
  return true;
}

/**
 * Persistent, credential-scoped dynamic model discovery and eligibility service.
 * Uses PostgreSQL for durability, Redis for distributed refresh locking, and
 * enriches discovered models with maintained catalog pricing/capability metadata.
 */
export class ModelDiscoveryService {
  private readonly databaseService: DatabaseService;
  private readonly redisManager?: RedisManager;
  private readonly providerRegistry: ProviderRegistry;
  private readonly providerFactory: ProviderFactory;
  private readonly providerConfigService?: ProviderConfigService;
  private readonly ttlMs: number;
  private readonly inFlightRefreshes = new Map<string, Promise<void>>();
  private readonly staticCatalog = createDefaultModelCatalog();

  constructor(options: ModelDiscoveryServiceOptions) {
    this.databaseService = options.databaseService;
    this.redisManager = options.redisManager;
    this.providerRegistry = options.providerRegistry;
    this.providerFactory = options.providerFactory;
    this.providerConfigService = options.providerConfigService;
    this.ttlMs = Math.max(30, options.ttlSeconds ?? 600) * 1000;
  }

  private logEvent(event: string, data: Record<string, unknown>): void {
    console.log(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        event,
        ...data,
      })
    );
  }

  private async acquireDistributedLock(lockKey: string): Promise<boolean> {
    const client = this.redisManager?.isReady()
      ? this.redisManager.getClient()
      : null;
    if (!client) return true;
    try {
      const evalClient = client as unknown as {
        eval?: (
          script: string,
          opts: { keys: string[]; arguments: string[] }
        ) => Promise<unknown>;
      };
      if (typeof evalClient.eval === "function") {
        const res = await evalClient.eval(
          "return redis.call('SET', KEYS[1], '1', 'NX', 'PX', ARGV[1])",
          { keys: [lockKey], arguments: ["15000"] }
        );
        return res === "OK";
      }
      return true;
    } catch {
      return true;
    }
  }

  private async releaseDistributedLock(lockKey: string): Promise<void> {
    const client = this.redisManager?.isReady()
      ? this.redisManager.getClient()
      : null;
    if (!client) return;
    try {
      await client.del(lockKey);
    } catch {
      // Ignore lock release failures; TTL expires automatically.
    }
  }

  private async resolveAdapterForScope(
    providerId: ProviderId,
    mode: "BYOK" | "MANAGED",
    tenantId?: string | null
  ) {
    if (mode === "MANAGED") {
      if (!this.providerRegistry.isAvailable(providerId)) {
        return null;
      }
      return this.providerRegistry.get(providerId);
    }

    if (!tenantId || !this.providerConfigService) {
      return null;
    }
    const cred = await this.providerConfigService.resolveExecutionCredential(
      tenantId,
      providerId
    );
    if (!cred || cred.mode !== "BYOK") {
      return null;
    }
    return this.providerFactory.createProviderWithCredentials(providerId, {
      apiKey: cred.apiKey,
      defaultModel: cred.defaultModel,
    });
  }

  public async refreshProvider(params: {
    mode: "BYOK" | "MANAGED";
    tenantId?: string | null;
    provider: ProviderId;
    force?: boolean;
  }): Promise<void> {
    const { mode, tenantId, provider, force = false } = params;
    const scopeKey = buildDiscoveryScopeKey(mode, tenantId);
    const inFlightKey = `${scopeKey}:${provider}`;

    const existingPromise = this.inFlightRefreshes.get(inFlightKey);
    if (existingPromise) {
      return existingPromise;
    }

    const run = async () => {
      const client = this.databaseService.getClient();
      const prismaProvider = toPrismaProvider(provider);

      if (!force && client) {
        const sync = await client.discoverySyncState.findUnique({
          where: { scopeKey_provider: { scopeKey, provider: prismaProvider } },
        });
        if (
          sync?.lastSuccessAt &&
          Date.now() - sync.lastSuccessAt.getTime() < this.ttlMs
        ) {
          return;
        }
      }

      const lockKey = `lock:discovery:${scopeKey}:${provider}`;
      const locked = await this.acquireDistributedLock(lockKey);
      if (!locked) {
        return;
      }

      try {
        const adapter = await this.resolveAdapterForScope(
          provider,
          mode,
          tenantId
        );
        if (!adapter?.discoverModels) {
          return;
        }

        this.logEvent("discovery.started", { scopeKey, provider, mode });
        const discovered = await adapter.discoverModels();
        await this.persistDiscoveredModels({
          scopeKey,
          tenantId: mode === "BYOK" ? (tenantId ?? null) : null,
          mode: mode as ProviderMode,
          provider,
          models: discovered,
        });
        this.logEvent("discovery.succeeded", {
          scopeKey,
          provider,
          mode,
          modelCount: discovered.length,
        });
      } catch (error) {
        const errCode =
          typeof error === "object" && error !== null && "code" in error
            ? String((error as { code?: unknown }).code ?? "DISCOVERY_ERROR")
            : "DISCOVERY_ERROR";
        const errMessage =
          error instanceof Error
            ? error.message.slice(0, 240)
            : "Failed to discover models from provider.";

        this.logEvent("discovery.failed", {
          scopeKey,
          provider,
          mode,
          errorCode: errCode,
        });

        if (client) {
          const existingCount = await client.discoveredModel.count({
            where: { scopeKey, provider: prismaProvider },
          });
          await client.discoverySyncState.upsert({
            where: { scopeKey_provider: { scopeKey, provider: prismaProvider } },
            create: {
              scopeKey,
              provider: prismaProvider,
              lastAttemptAt: new Date(),
              freshnessStatus: existingCount > 0 ? "STALE" : "FAILED",
              modelCount: existingCount,
              lastErrorCode: errCode,
              lastErrorMessage: errMessage,
            },
            update: {
              lastAttemptAt: new Date(),
              freshnessStatus: existingCount > 0 ? "STALE" : "FAILED",
              modelCount: existingCount,
              lastErrorCode: errCode,
              lastErrorMessage: errMessage,
            },
          });
        }
      } finally {
        await this.releaseDistributedLock(lockKey);
      }
    };

    const promise = run().finally(() => {
      this.inFlightRefreshes.delete(inFlightKey);
    });
    this.inFlightRefreshes.set(inFlightKey, promise);
    return promise;
  }

  private async persistDiscoveredModels(params: {
    scopeKey: string;
    tenantId: string | null;
    mode: ProviderMode;
    provider: ProviderId;
    models: DiscoveredProviderModel[];
  }): Promise<void> {
    const client = this.databaseService.getClient();
    if (!client) return;

    const prismaProvider = toPrismaProvider(params.provider);
    const now = new Date();
    const seenIds = new Set<string>();

    for (const m of params.models) {
      seenIds.add(m.modelId);
      const staticEntry = this.staticCatalog.findModel(params.provider, m.modelId);

      await client.discoveredModel.upsert({
        where: {
          scopeKey_provider_modelId: {
            scopeKey: params.scopeKey,
            provider: prismaProvider,
            modelId: m.modelId,
          },
        },
        create: {
          scopeKey: params.scopeKey,
          tenantId: params.tenantId,
          mode: params.mode,
          provider: prismaProvider,
          modelId: m.modelId,
          displayName: staticEntry?.displayName ?? m.displayName,
          capabilities: (staticEntry?.capabilities ?? m.capabilities) as string[],
          inputModalities: m.inputModalities,
          outputModalities: m.outputModalities,
          contextWindow: staticEntry?.maxContextWindow ?? m.contextWindow,
          maxOutputTokens: staticEntry?.maxOutputTokens ?? m.maxOutputTokens,
          supportsStreaming: m.supportsStreaming,
          supportsToolCalling: m.supportsToolCalling,
          lifecycleStatus: m.lifecycleStatus,
          availabilityStatus: m.availabilityStatus,
          freeTierStatus: m.freeTierStatus,
          inputPricePerMillion: staticEntry?.inputPricePerMillionTokens ?? null,
          outputPricePerMillion:
            staticEntry?.outputPricePerMillionTokens ?? null,
          discoveredAt: now,
        },
        update: {
          displayName: staticEntry?.displayName ?? m.displayName,
          capabilities: (staticEntry?.capabilities ?? m.capabilities) as string[],
          inputModalities: m.inputModalities,
          outputModalities: m.outputModalities,
          contextWindow: staticEntry?.maxContextWindow ?? m.contextWindow,
          maxOutputTokens: staticEntry?.maxOutputTokens ?? m.maxOutputTokens,
          supportsStreaming: m.supportsStreaming,
          supportsToolCalling: m.supportsToolCalling,
          lifecycleStatus: m.lifecycleStatus,
          availabilityStatus: m.availabilityStatus,
          freeTierStatus: m.freeTierStatus,
          inputPricePerMillion: staticEntry?.inputPricePerMillionTokens ?? null,
          outputPricePerMillion:
            staticEntry?.outputPricePerMillionTokens ?? null,
          lastErrorCode: null,
          lastErrorMessage: null,
          discoveredAt: now,
        },
      });
    }

    // Mark models no longer returned by provider as DEPRECATED rather than deleting preference/audit state
    if (seenIds.size > 0) {
      await client.discoveredModel.updateMany({
        where: {
          scopeKey: params.scopeKey,
          provider: prismaProvider,
          modelId: { notIn: Array.from(seenIds) },
          lifecycleStatus: { not: "DEPRECATED" },
        },
        data: {
          lifecycleStatus: "DEPRECATED",
          availabilityStatus: "DEPRECATED",
        },
      });
    }

    await client.discoverySyncState.upsert({
      where: {
        scopeKey_provider: {
          scopeKey: params.scopeKey,
          provider: prismaProvider,
        },
      },
      create: {
        scopeKey: params.scopeKey,
        provider: prismaProvider,
        lastAttemptAt: now,
        lastSuccessAt: now,
        freshnessStatus: "FRESH",
        modelCount: params.models.length,
        lastErrorCode: null,
        lastErrorMessage: null,
      },
      update: {
        lastAttemptAt: now,
        lastSuccessAt: now,
        freshnessStatus: "FRESH",
        modelCount: params.models.length,
        lastErrorCode: null,
        lastErrorMessage: null,
      },
    });
  }

  public async invalidateScope(
    mode: "BYOK" | "MANAGED",
    tenantId?: string | null,
    provider?: ProviderId
  ): Promise<void> {
    const client = this.databaseService.getClient();
    if (!client) return;
    const scopeKey = buildDiscoveryScopeKey(mode, tenantId);
    await client.discoverySyncState.deleteMany({
      where: {
        scopeKey,
        ...(provider ? { provider: toPrismaProvider(provider) } : {}),
      },
    });
    if (provider) {
      await client.discoveredModel.deleteMany({
        where: { scopeKey, provider: toPrismaProvider(provider) },
      });
    }
  }

  public async recordModelOutcome(params: {
    mode: "BYOK" | "MANAGED";
    tenantId?: string | null;
    provider: ProviderId;
    modelId: string;
    availabilityStatus: ModelAvailabilityStatus;
    errorCode?: string;
    errorMessage?: string;
    cooldownMs?: number;
  }): Promise<void> {
    const client = this.databaseService.getClient();
    if (!client) return;

    const scopeKey = buildDiscoveryScopeKey(params.mode, params.tenantId);
    const prismaProvider = toPrismaProvider(params.provider);
    const cooldownUntil =
      params.cooldownMs && params.cooldownMs > 0
        ? new Date(Date.now() + params.cooldownMs)
        : null;

    await client.discoveredModel.updateMany({
      where: {
        scopeKey,
        provider: prismaProvider,
        modelId: params.modelId,
      },
      data: {
        availabilityStatus: params.availabilityStatus,
        lastErrorCode: params.errorCode ?? null,
        lastErrorMessage: params.errorMessage?.slice(0, 240) ?? null,
        cooldownUntil,
      },
    });

    this.logEvent("model.eligibility_changed", {
      scopeKey,
      provider: params.provider,
      modelId: params.modelId,
      availabilityStatus: params.availabilityStatus,
      errorCode: params.errorCode ?? null,
    });

    // Trigger non-blocking background refresh when a model is reported unavailable/deprecated
    if (
      params.availabilityStatus === "UNAVAILABLE" ||
      params.availabilityStatus === "DEPRECATED"
    ) {
      void this.refreshProvider({
        mode: params.mode,
        tenantId: params.tenantId,
        provider: params.provider,
        force: true,
      }).catch(() => {});
    }
  }

  public async setModelDisabled(params: {
    mode: "BYOK" | "MANAGED";
    tenantId?: string | null;
    provider: ProviderId;
    modelId: string;
    disabled: boolean;
  }): Promise<void> {
    const client = this.databaseService.getClient();
    if (!client) return;
    const scopeKey = buildDiscoveryScopeKey(params.mode, params.tenantId);
    await client.discoveredModel.updateMany({
      where: {
        scopeKey,
        provider: toPrismaProvider(params.provider),
        modelId: params.modelId,
      },
      data: { disabled: params.disabled },
    });
  }

  public async setModelPreference(params: {
    mode: "BYOK" | "MANAGED";
    tenantId?: string | null;
    provider: ProviderId;
    modelId: string;
    preferenceScore: number;
  }): Promise<void> {
    const client = this.databaseService.getClient();
    if (!client) return;
    const scopeKey = buildDiscoveryScopeKey(params.mode, params.tenantId);
    await client.discoveredModel.updateMany({
      where: {
        scopeKey,
        provider: toPrismaProvider(params.provider),
        modelId: params.modelId,
      },
      data: { preferenceScore: params.preferenceScore },
    });
  }

  public async getDiscoveredCatalog(params: {
    mode: "BYOK" | "MANAGED";
    tenantId?: string | null;
    providers?: ProviderId[];
    refreshIfStale?: boolean;
  }): Promise<{
    models: DiscoveredModelDto[];
    syncStates: DiscoverySyncStateDto[];
  }> {
    const client = this.databaseService.getClient();
    const scopeKey = buildDiscoveryScopeKey(params.mode, params.tenantId);
    if (!client) {
      return { models: [], syncStates: [] };
    }

    if (params.refreshIfStale && params.providers?.length) {
      await Promise.all(
        params.providers.map((p) =>
          this.refreshProvider({
            mode: params.mode,
            tenantId: params.tenantId,
            provider: p,
          })
        )
      );
    }

    const [rows, syncRows] = await Promise.all([
      client.discoveredModel.findMany({
        where: {
          scopeKey,
          ...(params.providers?.length
            ? { provider: { in: params.providers.map(toPrismaProvider) } }
            : {}),
        },
        orderBy: [
          { preferenceScore: "desc" },
          { provider: "asc" },
          { modelId: "asc" },
        ],
      }),
      client.discoverySyncState.findMany({
        where: {
          scopeKey,
          ...(params.providers?.length
            ? { provider: { in: params.providers.map(toPrismaProvider) } }
            : {}),
        },
      }),
    ]);

    const models: DiscoveredModelDto[] = rows.map((r) => ({
      id: r.id,
      scopeKey: r.scopeKey,
      provider: fromPrismaProvider(r.provider),
      modelId: r.modelId,
      displayName: r.displayName,
      capabilities: Array.isArray(r.capabilities)
        ? (r.capabilities as ModelCapability[])
        : ["text"],
      inputModalities: Array.isArray(r.inputModalities)
        ? (r.inputModalities as string[])
        : ["text"],
      outputModalities: Array.isArray(r.outputModalities)
        ? (r.outputModalities as string[])
        : ["text"],
      contextWindow: r.contextWindow,
      maxOutputTokens: r.maxOutputTokens,
      supportsStreaming: r.supportsStreaming,
      supportsToolCalling: r.supportsToolCalling,
      lifecycleStatus: r.lifecycleStatus,
      availabilityStatus: r.availabilityStatus,
      freeTierStatus: r.freeTierStatus,
      inputPricePerMillion: r.inputPricePerMillion,
      outputPricePerMillion: r.outputPricePerMillion,
      disabled: r.disabled,
      preferenceScore: r.preferenceScore,
      eligible: isEligibleModel(r),
      lastErrorCode: r.lastErrorCode,
      lastErrorMessage: r.lastErrorMessage,
      discoveredAt: r.discoveredAt.toISOString(),
      cooldownUntil: r.cooldownUntil ? r.cooldownUntil.toISOString() : null,
    }));

    const syncStates: DiscoverySyncStateDto[] = syncRows.map((s) => ({
      provider: fromPrismaProvider(s.provider),
      lastAttemptAt: s.lastAttemptAt.toISOString(),
      lastSuccessAt: s.lastSuccessAt ? s.lastSuccessAt.toISOString() : null,
      freshnessStatus: s.freshnessStatus as DiscoverySyncStateDto["freshnessStatus"],
      modelCount: s.modelCount,
      lastErrorCode: s.lastErrorCode,
      lastErrorMessage: s.lastErrorMessage,
    }));

    return { models, syncStates };
  }
}
