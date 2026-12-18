import type { PrismaClient, ProviderConfigStatus } from "@prisma/client";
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
    try {
      return await client.providerConfiguration.create({
        data: {
          tenantId: input.tenantId,
          provider: input.provider,
          mode: input.mode ?? "MANAGED",
          encryptedCredentials:
            input.mode === "BYOK" ? (input.encryptedCredentials ?? null) : null,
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

  public async findByTenant(tenantId: string): Promise<ProviderConfigRecord[]> {
    const client = this.requireClient();
    return client.providerConfiguration.findMany({
      where: { tenantId },
      orderBy: { provider: "asc" },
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
}
