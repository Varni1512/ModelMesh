import type {
  CredentialValidationStatus,
  PrismaClient,
  ProviderConfigStatus,
  ProviderMode,
  ProviderType,
} from "@prisma/client";
import {
  ConflictError,
  DatabaseUnavailableError,
  NotFoundError,
} from "../../utils/errors.js";
import type { DatabaseService } from "../database/database.service.js";
import type {
  CreateProviderConfigInput,
  ProviderConfigRecord,
} from "./provider-config.types.js";

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

export class ProviderConfigRepository {
  constructor(private readonly databaseService: DatabaseService) {}

  private requireClient(): PrismaClient {
    const client = this.databaseService.getClient();
    if (!client) {
      throw new DatabaseUnavailableError();
    }
    return client;
  }

  public async create(
    input: CreateProviderConfigInput
  ): Promise<ProviderConfigRecord> {
    const client = this.requireClient();
    const mode = input.mode ?? "MANAGED";
    try {
      return await client.providerConfiguration.create({
        data: {
          tenantId: input.tenantId,
          provider: input.provider,
          mode,
          encryptedCredentials:
            mode === "BYOK" ? (input.encryptedCredentials ?? null) : null,
          encryptionVersion:
            mode === "BYOK" ? (input.encryptionVersion ?? null) : null,
          credentialStatus: input.credentialStatus ?? "NOT_CONFIGURED",
          status: input.status ?? "ACTIVE",
          defaultModel: input.defaultModel ?? null,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictError(
          `Provider configuration for '${input.provider}' already exists in this tenant.`
        );
      }
      throw error;
    }
  }

  public async upsertByokCredentials(params: {
    tenantId: string;
    provider: ProviderType;
    encryptedCredentials: string;
    encryptionVersion: string;
    defaultModel?: string | null;
  }): Promise<ProviderConfigRecord> {
    const client = this.requireClient();
    return client.providerConfiguration.upsert({
      where: {
        tenantId_provider: {
          tenantId: params.tenantId,
          provider: params.provider,
        },
      },
      create: {
        tenantId: params.tenantId,
        provider: params.provider,
        mode: "BYOK",
        encryptedCredentials: params.encryptedCredentials,
        encryptionVersion: params.encryptionVersion,
        credentialStatus: "PENDING_VALIDATION",
        status: "ACTIVE",
        defaultModel: params.defaultModel ?? null,
      },
      update: {
        mode: "BYOK",
        encryptedCredentials: params.encryptedCredentials,
        encryptionVersion: params.encryptionVersion,
        credentialStatus: "PENDING_VALIDATION",
        status: "ACTIVE",
        lastErrorCode: null,
        lastErrorMessage: null,
        ...(params.defaultModel !== undefined
          ? { defaultModel: params.defaultModel }
          : {}),
      },
    });
  }

  public async findByTenant(tenantId: string): Promise<ProviderConfigRecord[]> {
    const client = this.requireClient();
    return client.providerConfiguration.findMany({
      where: { tenantId },
      orderBy: { provider: "asc" },
    });
  }

  public async findByTenantAndProvider(
    tenantId: string,
    provider: ProviderType
  ): Promise<ProviderConfigRecord | null> {
    const client = this.requireClient();
    return client.providerConfiguration.findUnique({
      where: {
        tenantId_provider: {
          tenantId,
          provider,
        },
      },
    });
  }

  public async findByIdAndTenant(
    id: string,
    tenantId: string
  ): Promise<ProviderConfigRecord | null> {
    const client = this.requireClient();
    return client.providerConfiguration.findFirst({
      where: { id, tenantId },
    });
  }

  public async updateStatus(
    id: string,
    tenantId: string,
    status: ProviderConfigStatus
  ): Promise<ProviderConfigRecord> {
    const client = this.requireClient();
    const existing = await this.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new NotFoundError(
        `Provider configuration '${id}' not found in tenant.`
      );
    }

    return client.providerConfiguration.update({
      where: { id, tenantId },
      data: { status },
    });
  }

  public async updateByTenantAndProvider(
    tenantId: string,
    provider: ProviderType,
    data: {
      mode?: ProviderMode;
      status?: ProviderConfigStatus;
      defaultModel?: string | null;
      encryptedCredentials?: string | null;
      encryptionVersion?: string | null;
      credentialStatus?: CredentialValidationStatus;
      lastValidatedAt?: Date | null;
      lastUsedAt?: Date | null;
      lastErrorCode?: string | null;
      lastErrorMessage?: string | null;
    }
  ): Promise<ProviderConfigRecord> {
    const client = this.requireClient();
    const existing = await this.findByTenantAndProvider(tenantId, provider);
    if (!existing) {
      throw new NotFoundError(
        `Provider configuration for '${provider}' not found in tenant.`
      );
    }

    return client.providerConfiguration.update({
      where: {
        tenantId_provider: {
          tenantId,
          provider,
        },
      },
      data,
    });
  }

  public async touchLastUsed(
    tenantId: string,
    provider: ProviderType,
    now: Date = new Date()
  ): Promise<void> {
    const client = this.databaseService.getClient();
    if (!client) return;
    await client.providerConfiguration.updateMany({
      where: { tenantId, provider },
      data: { lastUsedAt: now },
    });
  }
}
