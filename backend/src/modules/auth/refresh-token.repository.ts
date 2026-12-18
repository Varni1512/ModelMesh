import type { PrismaClient } from "@prisma/client";
import { DatabaseUnavailableError } from "../../utils/errors.js";
import type { DatabaseService } from "../database/database.service.js";
import type { RefreshTokenRecord } from "./auth.types.js";

export interface CreateRefreshTokenData {
  userId: string;
  tenantId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
}

export class RefreshTokenRepository {
  constructor(private readonly databaseService: DatabaseService) {}

  private requireClient(): PrismaClient {
    const client = this.databaseService.getClient();
    if (!client) {
      throw new DatabaseUnavailableError();
    }
    return client;
  }

  public async create(
    data: CreateRefreshTokenData
  ): Promise<RefreshTokenRecord> {
    const client = this.requireClient();
    return client.refreshToken.create({
      data: {
        userId: data.userId,
        tenantId: data.tenantId,
        familyId: data.familyId,
        tokenHash: data.tokenHash,
        expiresAt: data.expiresAt,
      },
    });
  }

  public async findByHash(
    tokenHash: string
  ): Promise<RefreshTokenRecord | null> {
    const client = this.requireClient();
    return client.refreshToken.findUnique({
      where: { tokenHash },
    });
  }

  public async rotate(
    existingId: string,
    tenantId: string,
    nextData: CreateRefreshTokenData,
    revokedAt: Date = new Date()
  ): Promise<RefreshTokenRecord> {
    const client = this.requireClient();
    return client.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({
        data: {
          userId: nextData.userId,
          tenantId,
          familyId: nextData.familyId,
          tokenHash: nextData.tokenHash,
          expiresAt: nextData.expiresAt,
        },
      });

      await tx.refreshToken.updateMany({
        where: { id: existingId, tenantId },
        data: {
          revokedAt,
          replacedByTokenId: created.id,
        },
      });

      return created;
    });
  }

  public async revokeFamily(
    familyId: string,
    tenantId: string,
    revokedAt: Date = new Date()
  ): Promise<void> {
    const client = this.requireClient();
    await client.refreshToken.updateMany({
      where: { familyId, tenantId, revokedAt: null },
      data: { revokedAt },
    });
  }

  public async revokeByHash(
    tokenHash: string,
    revokedAt: Date = new Date()
  ): Promise<void> {
    const client = this.requireClient();
    await client.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt },
    });
  }
}
