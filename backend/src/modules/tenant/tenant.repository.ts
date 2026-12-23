import type { PrismaClient, ProviderMode, TenantStatus } from "@prisma/client";
import { ConflictError, DatabaseUnavailableError } from "../../utils/errors.js";
import type { DatabaseService } from "../database/database.service.js";
import type { CreateTenantInput, TenantRecord } from "./tenant.types.js";

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

export class TenantRepository {
  constructor(private readonly databaseService: DatabaseService) {}

  private requireClient(): PrismaClient {
    const client = this.databaseService.getClient();
    if (!client) {
      throw new DatabaseUnavailableError();
    }
    return client;
  }

  public async create(input: CreateTenantInput): Promise<TenantRecord> {
    const client = this.requireClient();
    try {
      return await client.tenant.create({
        data: {
          name: input.name,
          slug: input.slug,
          status: input.status ?? "ACTIVE",
          accountMode: input.accountMode ?? null,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictError(
          `Tenant with slug '${input.slug}' already exists.`
        );
      }
      throw error;
    }
  }

  public async findById(id: string): Promise<TenantRecord | null> {
    const client = this.requireClient();
    return client.tenant.findUnique({ where: { id } });
  }

  public async findBySlug(slug: string): Promise<TenantRecord | null> {
    const client = this.requireClient();
    return client.tenant.findUnique({ where: { slug } });
  }

  public async updateStatus(
    id: string,
    status: TenantStatus
  ): Promise<TenantRecord> {
    const client = this.requireClient();
    return client.tenant.update({
      where: { id },
      data: { status },
    });
  }

  public async updateAccountMode(
    id: string,
    accountMode: ProviderMode
  ): Promise<TenantRecord> {
    const client = this.requireClient();
    return client.tenant.update({
      where: { id },
      data: { accountMode },
    });
  }
}
