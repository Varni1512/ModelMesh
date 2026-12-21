import type { Prisma, WalletTransactionType } from "@prisma/client";
import {
  microUsdToUsdString,
  type SafeWallet,
  type SafeWalletTransaction,
} from "./billing.types.js";
import type {
  WalletRecord,
  WalletRepository,
  WalletTransactionRecord,
} from "./wallet.repository.js";

export function toSafeWallet(wallet: WalletRecord): SafeWallet {
  return {
    id: wallet.id,
    tenantId: wallet.tenantId,
    balanceMicroUsd: wallet.balanceMicroUsd.toString(),
    balanceUsd: microUsdToUsdString(wallet.balanceMicroUsd),
    reservedMicroUsd: wallet.reservedMicroUsd.toString(),
    reservedUsd: microUsdToUsdString(wallet.reservedMicroUsd),
    currency: wallet.currency,
    dailySpendLimitMicroUsd:
      wallet.dailySpendLimitMicroUsd !== null
        ? wallet.dailySpendLimitMicroUsd.toString()
        : null,
    monthlySpendLimitMicroUsd:
      wallet.monthlySpendLimitMicroUsd !== null
        ? wallet.monthlySpendLimitMicroUsd.toString()
        : null,
    lowBalanceThresholdMicroUsd: wallet.lowBalanceThresholdMicroUsd.toString(),
    isLowBalance:
      wallet.balanceMicroUsd <= wallet.lowBalanceThresholdMicroUsd,
    createdAt: wallet.createdAt,
    updatedAt: wallet.updatedAt,
  };
}

export function toSafeWalletTransaction(
  tx: WalletTransactionRecord
): SafeWalletTransaction {
  return {
    id: tx.id,
    walletId: tx.walletId,
    tenantId: tx.tenantId,
    type: tx.type,
    amountMicroUsd: tx.amountMicroUsd.toString(),
    amountUsd: microUsdToUsdString(tx.amountMicroUsd),
    currency: tx.currency,
    referenceId: tx.referenceId,
    idempotencyKey: tx.idempotencyKey,
    status: tx.status,
    metadata: tx.metadata,
    createdAt: tx.createdAt,
  };
}

export class WalletService {
  constructor(private readonly walletRepository: WalletRepository) {}

  public async getWallet(tenantId: string): Promise<SafeWallet> {
    const wallet = await this.walletRepository.getOrCreateWallet(tenantId);
    return toSafeWallet(wallet);
  }

  public async creditWallet(params: {
    tenantId: string;
    type: WalletTransactionType;
    amountMicroUsd: bigint;
    idempotencyKey: string;
    referenceId?: string;
    metadata?: Prisma.InputJsonValue;
  }): Promise<{ wallet: SafeWallet; transaction: SafeWalletTransaction }> {
    const result = await this.walletRepository.credit(params);
    return {
      wallet: toSafeWallet(result.wallet),
      transaction: toSafeWalletTransaction(result.transaction),
    };
  }

  public async reserveForExecution(
    tenantId: string,
    amountMicroUsd: bigint
  ): Promise<SafeWallet> {
    const wallet = await this.walletRepository.reserve({
      tenantId,
      amountMicroUsd,
    });
    return toSafeWallet(wallet);
  }

  public async settleExecution(params: {
    tenantId: string;
    reservedMicroUsd: bigint;
    actualChargeMicroUsd: bigint;
    idempotencyKey: string;
    referenceId?: string;
    metadata?: Prisma.InputJsonValue;
  }): Promise<{ wallet: SafeWallet; transaction: SafeWalletTransaction }> {
    const result = await this.walletRepository.settleReservation(params);
    return {
      wallet: toSafeWallet(result.wallet),
      transaction: toSafeWalletTransaction(result.transaction),
    };
  }

  public async releaseExecution(
    tenantId: string,
    reservedMicroUsd: bigint
  ): Promise<void> {
    await this.walletRepository.releaseReservation({
      tenantId,
      reservedMicroUsd,
    });
  }

  public async listTransactions(
    tenantId: string,
    page = 1,
    limit = 20
  ): Promise<{
    items: SafeWalletTransaction[];
    total: number;
    page: number;
    limit: number;
  }> {
    const { items, total } = await this.walletRepository.listTransactions(
      tenantId,
      page,
      limit
    );
    return {
      items: items.map(toSafeWalletTransaction),
      total,
      page,
      limit,
    };
  }
}
