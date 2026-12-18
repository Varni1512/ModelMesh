import type { PrismaClient, UserRole, UserStatus } from "@prisma/client";
import {
  ConflictError,
  DatabaseUnavailableError,
  NotFoundError,
} from "../../utils/errors.js";
import type { DatabaseService } from "../database/database.service.js";
import type { CreateUserInput, UserRecord } from "./user.types.js";

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

export class UserRepository {
  constructor(private readonly databaseService: DatabaseService) {}

  private requireClient(): PrismaClient {
    const client = this.databaseService.getClient();
    if (!client) {
      throw new DatabaseUnavailableError();
    }
    return client;
  }

  public async create(input: CreateUserInput): Promise<UserRecord> {
    const client = this.requireClient();
    try {
      return await client.user.create({
        data: {
          tenantId: input.tenantId,
          email: input.email.toLowerCase(),
          name: input.name,
          role: input.role ?? "DEVELOPER",
          status: input.status ?? "ACTIVE",
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictError(
          `User with email '${input.email}' already exists in this tenant.`
        );
      }
      throw error;
    }
  }

  public async findByTenant(tenantId: string): Promise<UserRecord[]> {
    const client = this.requireClient();
    return client.user.findMany({
      where: { tenantId },
      orderBy: { createdAt: "asc" },
    });
  }

  public async findByIdAndTenant(
    id: string,
    tenantId: string
  ): Promise<UserRecord | null> {
    const client = this.requireClient();
    return client.user.findFirst({
      where: { id, tenantId },
    });
  }

  public async updateRoleAndStatus(
    id: string,
    tenantId: string,
    updates: { role?: UserRole; status?: UserStatus }
  ): Promise<UserRecord> {
    const client = this.requireClient();
    const existing = await this.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new NotFoundError(`User '${id}' not found in tenant.`);
    }

    return client.user.update({
      where: { id },
      data: {
        ...(updates.role ? { role: updates.role } : {}),
        ...(updates.status ? { status: updates.status } : {}),
      },
    });
  }
}
