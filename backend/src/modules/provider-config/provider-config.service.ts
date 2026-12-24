import type {
  ProviderConfigStatus,
  ProviderMode,
  ProviderType,
} from "@prisma/client";
import { z } from "zod";
import { isProviderConfigured } from "../../config/providers.js";
import type { ProviderId } from "../../types/llm.types.js";
import { NotFoundError, ValidationError } from "../../utils/errors.js";
import type { CredentialEncryptionService } from "../crypto/credential-encryption.service.js";
import type { ModelDiscoveryService } from "../discovery/model-discovery.service.js";
import type { ProviderCredentialValidator } from "./provider-credential.validator.js";
import type { ProviderConfigRepository } from "./provider-config.repository.js";
import type {
  CreateProviderConfigInput,
  ProviderConfigRecord,
  ResolvedExecutionCredential,
  SafeProviderConfig,
} from "./provider-config.types.js";
import type { TenantProviderClientCache } from "./tenant-provider-cache.js";

const createProviderConfigSchema = z.object({
  tenantId: z.string().uuid("Invalid tenant ID."),
  provider: z.enum(["GROQ", "OPENAI", "GEMINI", "ANTHROPIC"]),
  mode: z.enum(["BYOK", "MANAGED"]).optional(),
  encryptedCredentials: z.string().nullable().optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "REVOKED"]).optional(),
  defaultModel: z.string().trim().min(1).max(128).nullable().optional(),
});

const setByokSchema = z.object({
  apiKey: z
    .string()
    .trim()
    .min(8, "Provider API key is too short.")
    .max(512, "Provider API key is too long."),
  defaultModel: z.string().trim().min(1).max(128).nullable().optional(),
});

const updateConfigSchema = z.object({
  mode: z.enum(["BYOK", "MANAGED"]).optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  defaultModel: z.string().trim().min(1).max(128).nullable().optional(),
});

export function toPrismaProviderEnum(provider: string): ProviderType {
  switch (provider.trim().toLowerCase()) {
    case "groq":
      return "GROQ";
    case "openai":
      return "OPENAI";
    case "gemini":
      return "GEMINI";
    case "anthropic":
      return "ANTHROPIC";
    default:
      throw new ValidationError(`Unsupported provider '${provider}'.`);
  }
}

export function fromPrismaProviderEnum(provider: ProviderType): ProviderId {
  return provider.toLowerCase() as ProviderId;
}

export function toSafeProviderConfig(
  record: ProviderConfigRecord
): SafeProviderConfig {
  return {
    id: record.id,
    tenantId: record.tenantId,
    provider: record.provider,
    mode: record.mode,
    hasCredentials: Boolean(record.encryptedCredentials),
    encryptionVersion: record.encryptionVersion ?? null,
    credentialStatus: record.credentialStatus ?? "NOT_CONFIGURED",
    status: record.status,
    defaultModel: record.defaultModel,
    lastValidatedAt: record.lastValidatedAt ?? null,
    lastUsedAt: record.lastUsedAt ?? null,
    lastErrorCode: record.lastErrorCode ?? null,
    lastErrorMessage: record.lastErrorMessage ?? null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export interface ProviderConfigServiceOptions {
  encryptionService?: CredentialEncryptionService;
  validator?: ProviderCredentialValidator;
  clientCache?: TenantProviderClientCache;
  managedKeyResolver?: (
    providerId: ProviderId
  ) => { apiKey: string; defaultModel: string } | null;
}

function logAuditEvent(params: {
  action: string;
  tenantId: string;
  provider: ProviderType;
  status?: string;
}): void {
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      event: `provider_config.${params.action}`,
      tenantId: params.tenantId,
      provider: params.provider,
      ...(params.status ? { status: params.status } : {}),
    })
  );
}

export class ProviderConfigService {
  private readonly encryptionService?: CredentialEncryptionService;
  private readonly validator?: ProviderCredentialValidator;
  private readonly clientCache?: TenantProviderClientCache;
  private readonly managedKeyResolver?: (
    providerId: ProviderId
  ) => { apiKey: string; defaultModel: string } | null;
  private discoveryService?: ModelDiscoveryService;

  constructor(
    private readonly providerConfigRepository: ProviderConfigRepository,
    options: ProviderConfigServiceOptions = {}
  ) {
    this.encryptionService = options.encryptionService;
    this.validator = options.validator;
    this.clientCache = options.clientCache;
    this.managedKeyResolver = options.managedKeyResolver;
  }

  public setDiscoveryService(service: ModelDiscoveryService): void {
    this.discoveryService = service;
  }

  public async createConfig(
    input: CreateProviderConfigInput
  ): Promise<SafeProviderConfig> {
    const parsed = createProviderConfigSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid provider configuration payload.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "body",
          message: i.message,
        }))
      );
    }

    const mode = parsed.data.mode ?? "MANAGED";
    if (mode === "MANAGED" && parsed.data.encryptedCredentials) {
      throw new ValidationError(
        "Managed provider configurations cannot store customer credentials."
      );
    }

    const record = await this.providerConfigRepository.create(parsed.data);
    return toSafeProviderConfig(record);
  }

  public async listByTenant(tenantId: string): Promise<SafeProviderConfig[]> {
    const records = await this.providerConfigRepository.findByTenant(tenantId);
    return records.map(toSafeProviderConfig);
  }

  public async getByTenantAndProvider(
    tenantId: string,
    provider: ProviderType
  ): Promise<SafeProviderConfig> {
    const record =
      await this.providerConfigRepository.findByTenantAndProvider(
        tenantId,
        provider
      );
    if (!record) {
      throw new NotFoundError(
        `Provider configuration for '${provider}' not found in tenant.`
      );
    }
    return toSafeProviderConfig(record);
  }

  public async updateStatus(
    id: string,
    tenantId: string,
    status: ProviderConfigStatus
  ): Promise<SafeProviderConfig> {
    const updated = await this.providerConfigRepository.updateStatus(
      id,
      tenantId,
      status
    );
    this.clientCache?.invalidateTenantProvider(
      tenantId,
      fromPrismaProviderEnum(updated.provider)
    );
    return toSafeProviderConfig(updated);
  }

  public async setByokCredentials(
    tenantId: string,
    provider: ProviderType,
    input: unknown
  ): Promise<SafeProviderConfig> {
    const parsed = setByokSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid BYOK credential payload.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "body",
          message: i.message,
        }))
      );
    }

    if (!this.encryptionService) {
      throw new Error("CredentialEncryptionService is not configured.");
    }

    const encrypted = this.encryptionService.encrypt(parsed.data.apiKey);
    const saved = await this.providerConfigRepository.upsertByokCredentials({
      tenantId,
      provider,
      encryptedCredentials: encrypted.payload,
      encryptionVersion: encrypted.version,
      defaultModel: parsed.data.defaultModel,
    });

    this.clientCache?.invalidateTenantProvider(
      tenantId,
      fromPrismaProviderEnum(provider)
    );
    logAuditEvent({
      action: "credentials_set",
      tenantId,
      provider,
      status: saved.credentialStatus,
    });
    if (this.discoveryService) {
      void this.discoveryService
        .invalidateScope("BYOK", tenantId, fromPrismaProviderEnum(provider))
        .catch(() => undefined);
    }

    return toSafeProviderConfig(saved);
  }

  public async rotateByokCredentials(
    tenantId: string,
    provider: ProviderType,
    input: unknown
  ): Promise<SafeProviderConfig> {
    const existing =
      await this.providerConfigRepository.findByTenantAndProvider(
        tenantId,
        provider
      );
    if (!existing) {
      throw new NotFoundError(
        `Provider configuration for '${provider}' not found in tenant.`
      );
    }

    const parsed = setByokSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid BYOK credential rotation payload.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "body",
          message: i.message,
        }))
      );
    }

    if (!this.encryptionService) {
      throw new Error("CredentialEncryptionService is not configured.");
    }

    const encrypted = this.encryptionService.encrypt(parsed.data.apiKey);
    const updated =
      await this.providerConfigRepository.updateByTenantAndProvider(
        tenantId,
        provider,
        {
          mode: "BYOK",
          encryptedCredentials: encrypted.payload,
          encryptionVersion: encrypted.version,
          credentialStatus: "PENDING_VALIDATION",
          status: "ACTIVE",
          lastValidatedAt: null,
          lastErrorCode: null,
          lastErrorMessage: null,
        }
      );

    this.clientCache?.invalidateTenantProvider(
      tenantId,
      fromPrismaProviderEnum(provider)
    );
    logAuditEvent({
      action: "credentials_rotated",
      tenantId,
      provider,
      status: updated.credentialStatus,
    });
    if (this.discoveryService) {
      void this.discoveryService
        .invalidateScope("BYOK", tenantId, fromPrismaProviderEnum(provider))
        .catch(() => undefined);
    }

    return toSafeProviderConfig(updated);
  }

  public async validateCredentials(
    tenantId: string,
    provider: ProviderType
  ): Promise<SafeProviderConfig> {
    const existing =
      await this.providerConfigRepository.findByTenantAndProvider(
        tenantId,
        provider
      );
    if (!existing) {
      throw new NotFoundError(
        `Provider configuration for '${provider}' not found in tenant.`
      );
    }

    if (
      existing.mode !== "BYOK" ||
      !existing.encryptedCredentials ||
      !this.encryptionService ||
      !this.validator
    ) {
      throw new ValidationError(
        `No BYOK credentials stored for provider '${provider}'.`
      );
    }

    const plaintextKey = this.encryptionService.decrypt(
      existing.encryptedCredentials
    );
    const outcome = await this.validator.validate(provider, plaintextKey);

    const updated =
      await this.providerConfigRepository.updateByTenantAndProvider(
        tenantId,
        provider,
        {
          credentialStatus: outcome.status,
          lastValidatedAt: new Date(),
          lastErrorCode: outcome.errorCode ?? null,
          lastErrorMessage: outcome.errorMessage ?? null,
        }
      );

    logAuditEvent({
      action: "credentials_validated",
      tenantId,
      provider,
      status: outcome.status,
    });
    if (this.discoveryService && outcome.status === "VALID") {
      void this.discoveryService
        .refreshProvider({
          mode: "BYOK",
          tenantId,
          provider: fromPrismaProviderEnum(provider),
          force: true,
        })
        .catch(() => undefined);
    }

    return toSafeProviderConfig(updated);
  }

  public async updateConfig(
    tenantId: string,
    provider: ProviderType,
    input: unknown
  ): Promise<SafeProviderConfig> {
    const parsed = updateConfigSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid provider configuration update payload.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "body",
          message: i.message,
        }))
      );
    }

    const switchingToManaged = parsed.data.mode === "MANAGED";
    const updated =
      await this.providerConfigRepository.updateByTenantAndProvider(
        tenantId,
        provider,
        {
          ...(parsed.data.mode ? { mode: parsed.data.mode } : {}),
          ...(parsed.data.status ? { status: parsed.data.status } : {}),
          ...(parsed.data.defaultModel !== undefined
            ? { defaultModel: parsed.data.defaultModel }
            : {}),
          ...(switchingToManaged
            ? {
                encryptedCredentials: null,
                encryptionVersion: null,
                credentialStatus: "NOT_CONFIGURED",
                lastErrorCode: null,
                lastErrorMessage: null,
              }
            : {}),
        }
      );

    this.clientCache?.invalidateTenantProvider(
      tenantId,
      fromPrismaProviderEnum(provider)
    );
    logAuditEvent({
      action: "updated",
      tenantId,
      provider,
      status: updated.status,
    });

    return toSafeProviderConfig(updated);
  }

  public async revokeByokCredentials(
    tenantId: string,
    provider: ProviderType
  ): Promise<SafeProviderConfig> {
    const updated =
      await this.providerConfigRepository.updateByTenantAndProvider(
        tenantId,
        provider,
        {
          encryptedCredentials: null,
          encryptionVersion: null,
          credentialStatus: "DISABLED",
          status: "REVOKED",
          lastErrorCode: null,
          lastErrorMessage: null,
        }
      );

    this.clientCache?.invalidateTenantProvider(
      tenantId,
      fromPrismaProviderEnum(provider)
    );
    logAuditEvent({
      action: "credentials_revoked",
      tenantId,
      provider,
      status: updated.credentialStatus,
    });
    if (this.discoveryService) {
      void this.discoveryService
        .invalidateScope("BYOK", tenantId, fromPrismaProviderEnum(provider))
        .catch(() => undefined);
    }

    return toSafeProviderConfig(updated);
  }

  /**
   * Internal-only method for trusted execution paths. Never expose to controllers.
   */
  public async resolveExecutionCredential(
    tenantId: string,
    providerId: ProviderId
  ): Promise<ResolvedExecutionCredential | null> {
    const prismaProvider = toPrismaProviderEnum(providerId);
    let record: ProviderConfigRecord | null = null;

    try {
      record = await this.providerConfigRepository.findByTenantAndProvider(
        tenantId,
        prismaProvider
      );
    } catch {
      record = null;
    }

    if (record) {
      if (record.status !== "ACTIVE") {
        return null;
      }

      if (record.mode === "BYOK") {
        if (
          !record.encryptedCredentials ||
          !this.encryptionService ||
          record.credentialStatus === "INVALID" ||
          record.credentialStatus === "DISABLED"
        ) {
          return null;
        }

        const apiKey = this.encryptionService.decrypt(
          record.encryptedCredentials
        );
        return {
          mode: "BYOK",
          apiKey,
          defaultModel: record.defaultModel ?? undefined,
          fingerprint: `${record.encryptionVersion ?? "v1"}:${record.updatedAt.getTime()}`,
        };
      }
    }

    // Managed mode fallback when tenant has MANAGED config or no explicit override
    if (this.managedKeyResolver) {
      const managed = this.managedKeyResolver(providerId);
      if (!managed) return null;
      return {
        mode: "MANAGED",
        apiKey: managed.apiKey,
        defaultModel: record?.defaultModel ?? managed.defaultModel,
        fingerprint: "managed:env",
      };
    }

    return null;
  }

  /**
   * Determines which providers are usable for a given tenant (BYOK or MANAGED).
   */
  public async getUsableProvidersForTenant(
    tenantId: string
  ): Promise<Map<ProviderId, ProviderMode>> {
    const usable = new Map<ProviderId, ProviderMode>();
    const allProviders: ProviderId[] = ["groq", "openai", "gemini", "anthropic"];

    let configs: ProviderConfigRecord[] = [];
    try {
      configs = await this.providerConfigRepository.findByTenant(tenantId);
    } catch {
      configs = [];
    }

    const byProvider = new Map<ProviderId, ProviderConfigRecord>();
    for (const cfg of configs) {
      byProvider.set(fromPrismaProviderEnum(cfg.provider), cfg);
    }

    for (const providerId of allProviders) {
      const cfg = byProvider.get(providerId);
      if (cfg) {
        if (cfg.status !== "ACTIVE") {
          continue;
        }
        if (cfg.mode === "BYOK") {
          if (
            cfg.encryptedCredentials &&
            cfg.credentialStatus !== "INVALID" &&
            cfg.credentialStatus !== "DISABLED"
          ) {
            usable.set(providerId, "BYOK");
          }
          continue;
        }
      }

      if (isProviderConfigured(providerId)) {
        usable.set(providerId, "MANAGED");
      }
    }

    return usable;
  }
}
