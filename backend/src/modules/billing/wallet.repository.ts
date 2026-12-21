import type {
  Prisma,
  PrismaClient,
  WalletTransactionStatus,
  WalletTransactionType,
} from "@prisma/client";
import {
  DatabaseUnavailableError,
  InsufficientCreditsError,
  SpendingLimitExceededError,
} from "../../utils/errors.js";
import type { DatabaseService } from "../database/database.service.js";

export interface WalletRecord {
  id: string;
  tenantId: string;
  balanceMicroUsd: bigint;
  reservedMicroUsd: bigint;
  currency: string;
  dailySpendLimitMicroUsd: bigint | null;
  monthlySpendLimitMicroUsd: bigint | null;
  lowBalanceThresholdMicroUsd: bigint;
  createdAt: Date;
  updatedAt: Date;
}

export interface WalletTransactionRecord {
  id: string;
  walletId: string;
  tenantId: string;
  type: WalletTransactionType;
  amountMicroUsd: bigint;
  currency: string;
  referenceId: string | null;
  idempotencyKey: string;
  status: WalletTransactionStatus;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}

export class WalletRepository {
  constructor(private readonly databaseService: DatabaseService) {}

  private requireClient(): PrismaClient {
    const client = this.databaseService.getClient();
    if (!client) {
      throw new DatabaseUnavailableError();
    }
    return client;
  }

  public async getOrCreateWallet(tenantId: string): Promise<WalletRecord> {
    const client = this.requireClient();
    return client.wallet.upsert({
      where: { tenantId },
      create: { tenantId },
      update: {},
    });
  }

  public async findByTenant(tenantId: string): Promise<WalletRecord | null> {
    const client = this.requireClient();
    return client.wallet.findUnique({ where: { tenantId } });
  }

  public async credit(params: {
    tenantId: string;
    type: WalletTransactionType;
    amountMicroUsd: bigint;
    idempotencyKey: string;
    referenceId?: string;
    metadata?: Prisma.InputJsonValue;
  }): Promise<{ wallet: WalletRecord; transaction: WalletTransactionRecord }> {
    if (params.amountMicroUsd <= 0n) {
      throw new Error("Credit amount must be positive.");
    }

    const client = this.requireClient();
    return client.$transaction(async (tx) => {
      const existingTx = await tx.walletTransaction.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
      });
      if (existingTx) {
        const wallet = await tx.wallet.findUniqueOrThrow({
          where: { tenantId: params.tenantId },
        });
        return { wallet, transaction: existingTx };
      }

      const wallet = await tx.wallet.upsert({
        where: { tenantId: params.tenantId },
        create: {
          tenantId: params.tenantId,
          balanceMicroUsd: params.amountMicroUsd,
        },
        update: {
          balanceMicroUsd: { increment: params.amountMicroUsd },
        },
      });

      const transaction = await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          tenantId: params.tenantId,
          type: params.type,
          amountMicroUsd: params.amountMicroUsd,
          currency: wallet.currency,
          referenceId: params.referenceId ?? null,
          idempotencyKey: params.idempotencyKey,
          status: "COMPLETED",
          metadata: params.metadata ?? undefined,
        },
      });

      return { wallet, transaction };
    });
  }

  public async reserve(params: {
    tenantId: string;
    amountMicroUsd: bigint;
  }): Promise<WalletRecord> {
    if (params.amountMicroUsd < 0n) {
      throw new Error("Reserve amount cannot be negative.");
    }

    const client = this.requireClient();
    return client.$transaction(async (tx) => {
      const wallet = await tx.wallet.upsert({
        where: { tenantId: params.tenantId },
        create: { tenantId: params.tenantId },
        update: {},
      });

      if (wallet.dailySpendLimitMicroUsd !== null) {
        const dayStart = new Date();
        dayStart.setUTCHours(0, 0, 0, 0);
        const dailyDebits = await tx.walletTransaction.aggregate({
          where: {
            tenantId: params.tenantId,
            type: "USAGE_DEBIT",
            createdAt: { gte: dayStart },
          },
          _sum: { amountMicroUsd: true },
        });
        const spentToday = -(dailyDebits._sum.amountMicroUsd ?? 0n);
        if (spentToday + params.amountMicroUsd > wallet.dailySpendLimitMicroUsd) {
          throw new SpendingLimitExceededError(
            "Daily spending limit would be exceeded."
          );
        }
      }

      if (wallet.monthlySpendLimitMicroUsd !== null) {
        const monthStart = new Date();
        monthStart.setUTCDate(1);
        monthStart.setUTCHours(0, 0, 0, 0);
        const monthlyDebits = await tx.walletTransaction.aggregate({
          where: {
            tenantId: params.tenantId,
            type: "USAGE_DEBIT",
            createdAt: { gte: monthStart },
          },
          _sum: { amountMicroUsd: true },
        });
        const spentThisMonth = -(monthlyDebits._sum.amountMicroUsd ?? 0n);
        if (
          spentThisMonth + params.amountMicroUsd >
          wallet.monthlySpendLimitMicroUsd
        ) {
          throw new SpendingLimitExceededError(
            "Monthly spending limit would be exceeded."
          );
        }
      }

      if (params.amountMicroUsd === 0n) {
        if (wallet.balanceMicroUsd <= 0n) {
          throw new InsufficientCreditsError();
        }
        return wallet;
      }

      const updated = await tx.wallet.updateMany({
        where: {
          tenantId: params.tenantId,
          balanceMicroUsd: { gte: params.amountMicroUsd },
        },
        data: {
          balanceMicroUsd: { decrement: params.amountMicroUsd },
          reservedMicroUsd: { increment: params.amountMicroUsd },
        },
      });

      if (updated.count === 0) {
        throw new InsufficientCreditsError();
      }

      return tx.wallet.findUniqueOrThrow({
        where: { tenantId: params.tenantId },
      });
    });
  }

  public async settleReservation(params: {
    tenantId: string;
    reservedMicroUsd: bigint;
    actualChargeMicroUsd: bigint;
    idempotencyKey: string;
    referenceId?: string;
    metadata?: Prisma.InputJsonValue;
  }): Promise<{ wallet: WalletRecord; transaction: WalletTransactionRecord }> {
    const client = this.requireClient();
    const cappedCharge =
      params.actualChargeMicroUsd > params.reservedMicroUsd
        ? params.reservedMicroUsd
        : params.actualChargeMicroUsd;
    const unusedRelease = params.reservedMicroUsd - cappedCharge;

    return client.$transaction(async (tx) => {
      const existingTx = await tx.walletTransaction.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
      });
      if (existingTx) {
        const wallet = await tx.wallet.findUniqueOrThrow({
          where: { tenantId: params.tenantId },
        });
        return { wallet, transaction: existingTx };
      }

      const wallet = await tx.wallet.update({
        where: { tenantId: params.tenantId },
        data: {
          reservedMicroUsd: { decrement: params.reservedMicroUsd },
          ...(unusedRelease > 0n
            ? { balanceMicroUsd: { increment: unusedRelease } }
            : {}),
        },
      });

      const transaction = await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          tenantId: params.tenantId,
          type: "USAGE_DEBIT",
          amountMicroUsd: -cappedCharge,
          currency: wallet.currency,
          referenceId: params.referenceId ?? null,
          idempotencyKey: params.idempotencyKey,
          status: "COMPLETED",
          metadata: params.metadata ?? undefined,
        },
      });

      return { wallet, transaction };
    });
  }

  public async releaseReservation(params: {
    tenantId: string;
    reservedMicroUsd: bigint;
  }): Promise<void> {
    if (params.reservedMicroUsd <= 0n) return;
    const client = this.requireClient();
    await client.wallet.updateMany({
      where: {
        tenantId: params.tenantId,
        reservedMicroUsd: { gte: params.reservedMicroUsd },
      },
      data: {
        reservedMicroUsd: { decrement: params.reservedMicroUsd },
        balanceMicroUsd: { increment: params.reservedMicroUsd },
      },
    });
  }

  public async listTransactions(
    tenantId: string,
    page = 1,
    limit = 20
  ): Promise<{ items: WalletTransactionRecord[]; total: number }> {
    const client = this.requireClient();
    const skip = Math.max(0, (page - 1) * limit);

    const [items, total] = await Promise.all([
      client.walletTransaction.findMany({
        where: { tenantId },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      client.walletTransaction.count({ where: { tenantId } }),
    ]);

    return { items, total };
  }
}
