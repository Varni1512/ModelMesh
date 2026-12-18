import type { PrismaClient, TenantStatus } from "@prisma/client";
import { DatabaseUnavailableError, NotFoundError } from "../../utils/errors.js";
import type { DatabaseService } from "../database/database.service.js";
import type { ApiKeyRecord } from "./api-key.types.js";

export interface PersistApiKeyData {
  tenantId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  expiresAt?: Date | null;
}

export interface ApiKeyWithTenant extends ApiKeyRecord {
  tenant: {
    id: string;
    slug: string;
    status: TenantStatus;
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

  public async findByTenant(tenantId: string): Promise<ApiKeyRecord[]> {
    const client = this.requireClient();
    return client.apiKey.findMany({
      where: { tenantId },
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
