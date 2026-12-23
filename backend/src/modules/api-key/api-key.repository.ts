import { Prisma, type PrismaClient, type ProviderMode, type TenantStatus } from "@prisma/client";
import { DatabaseUnavailableError, NotFoundError } from "../../utils/errors.js";
import type { DatabaseService } from "../database/database.service.js";
import type {
  ApiKeyAllowedModels,
  ApiKeyMode,
  ApiKeyRecord,
  ApiKeyRoutingStrategy,
} from "./api-key.types.js";

export interface PersistApiKeyData {
  tenantId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  allowedModels?: ApiKeyAllowedModels | null;
  defaultRoutingStrategy?: ApiKeyRoutingStrategy;
  mode?: ApiKeyMode;
  expiresAt?: Date | null;
}

export interface ApiKeyWithTenant extends ApiKeyRecord {
  tenant: {
    id: string;
    slug: string;
    status: TenantStatus;
    accountMode: ProviderMode | null;
  };
}

export class ApiKeyRepository {
  constructor(private readonly databaseService: DatabaseService) {}

  private requireClient(): PrismaClient {
    const client = this.databaseService.getClient();
    if (!client) {
      throw new DatabaseUnavailableError();
    }
    return client;
  }

  public async create(data: PersistApiKeyData): Promise<ApiKeyRecord> {
    const client = this.requireClient();
    return client.apiKey.create({
      data: {
        tenantId: data.tenantId,
        name: data.name,
        keyPrefix: data.keyPrefix,
        keyHash: data.keyHash,
        allowedModels:
          data.allowedModels === undefined || data.allowedModels === null
            ? Prisma.JsonNull
            : (data.allowedModels as Prisma.InputJsonValue),
        ...(data.defaultRoutingStrategy !== undefined
          ? { defaultRoutingStrategy: data.defaultRoutingStrategy }
          : {}),
        ...(data.mode !== undefined ? { mode: data.mode } : {}),
        expiresAt: data.expiresAt ?? null,
      },
    });
  }

  public async findByIdAndTenant(
    id: string,
    tenantId: string
  ): Promise<ApiKeyRecord | null> {
    const client = this.requireClient();
    return client.apiKey.findFirst({
      where: { id, tenantId },
    });
  }

  public async findByTenant(
    tenantId: string,
    mode?: ApiKeyMode
  ): Promise<ApiKeyRecord[]> {
    const client = this.requireClient();
    return client.apiKey.findMany({
      where: {
        tenantId,
        ...(mode ? { mode } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
  }

  public async findByHash(keyHash: string): Promise<ApiKeyRecord | null> {
    const client = this.requireClient();
    return client.apiKey.findUnique({
      where: { keyHash },
    });
  }

  public async findByHashWithTenant(
    keyHash: string
  ): Promise<ApiKeyWithTenant | null> {
    const client = this.requireClient();
    return client.apiKey.findUnique({
      where: { keyHash },
      include: {
        tenant: {
          select: {
            id: true,
            slug: true,
            status: true,
            accountMode: true,
          },
        },
      },
    });
  }

  public async updateName(
    id: string,
    tenantId: string,
    name: string
  ): Promise<ApiKeyRecord> {
    const client = this.requireClient();
    const existing = await this.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new NotFoundError(`API key '${id}' not found in tenant.`);
    }

    return client.apiKey.update({
      where: { id, tenantId },
      data: { name },
    });
  }

  public async updatePermissions(
    id: string,
    tenantId: string,
    data: {
      name?: string;
      allowedModels?: ApiKeyAllowedModels | null;
      defaultRoutingStrategy?: ApiKeyRoutingStrategy;
    }
  ): Promise<ApiKeyRecord> {
    const client = this.requireClient();
    const existing = await this.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new NotFoundError(`API key '${id}' not found in tenant.`);
    }

    return client.apiKey.update({
      where: { id, tenantId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.allowedModels !== undefined
          ? {
              allowedModels:
                data.allowedModels === null
                  ? Prisma.JsonNull
                  : (data.allowedModels as Prisma.InputJsonValue),
            }
          : {}),
        ...(data.defaultRoutingStrategy !== undefined
          ? { defaultRoutingStrategy: data.defaultRoutingStrategy }
          : {}),
      },
    });
  }

  public async revoke(
    id: string,
    tenantId: string,
    revokedAt: Date = new Date()
  ): Promise<ApiKeyRecord> {
    const client = this.requireClient();
    const existing = await this.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new NotFoundError(`API key '${id}' not found in tenant.`);
    }

    return client.apiKey.update({
      where: { id, tenantId },
      data: { revokedAt },
    });
  }

  public async deletePermanently(
    id: string,
    tenantId: string
  ): Promise<ApiKeyRecord> {
    const client = this.requireClient();
    const existing = await this.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new NotFoundError(`API key '${id}' not found in tenant.`);
    }

    await client.apiKey.delete({
      where: { id, tenantId },
    });

    return existing;
  }

  public async rotate(
    id: string,
    tenantId: string,
    newKeyData: PersistApiKeyData,
    revokedAt: Date = new Date()
  ): Promise<ApiKeyRecord> {
    const client = this.requireClient();
    const existing = await this.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new NotFoundError(`API key '${id}' not found in tenant.`);
    }

    return client.$transaction(async (tx) => {
      await tx.apiKey.update({
        where: { id, tenantId },
        data: { revokedAt },
      });

      return tx.apiKey.create({
        data: {
          tenantId,
          name: newKeyData.name,
          keyPrefix: newKeyData.keyPrefix,
          keyHash: newKeyData.keyHash,
          allowedModels:
            newKeyData.allowedModels !== undefined
              ? newKeyData.allowedModels === null
                ? Prisma.JsonNull
                : (newKeyData.allowedModels as Prisma.InputJsonValue)
              : existing.allowedModels === null || existing.allowedModels === undefined
              ? Prisma.JsonNull
              : (existing.allowedModels as Prisma.InputJsonValue),
          defaultRoutingStrategy:
            newKeyData.defaultRoutingStrategy ?? existing.defaultRoutingStrategy ?? "balanced",
          mode: newKeyData.mode ?? existing.mode ?? "MANAGED",
          expiresAt: newKeyData.expiresAt ?? existing.expiresAt,
        },
      });
    });
  }

  public async touchLastUsed(
    id: string,
    tenantId: string,
    now: Date = new Date()
  ): Promise<void> {
    const client = this.databaseService.getClient();
    if (!client) return;

    await client.apiKey.updateMany({
      where: { id, tenantId },
      data: { lastUsedAt: now },
    });
  }
}
