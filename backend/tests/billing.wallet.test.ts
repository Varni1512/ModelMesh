import { describe, expect, it, vi } from "vitest";
import {
  calculateTokenChargeMicroUsd,
  ceilDivBigInt,
  microUsdToUsdString,
} from "../src/modules/billing/billing.types.js";
import { WalletRepository } from "../src/modules/billing/wallet.repository.js";
import { WalletService } from "../src/modules/billing/wallet.service.js";
import type { DatabaseService } from "../src/modules/database/database.service.js";
import {
  InsufficientCreditsError,
  SpendingLimitExceededError,
} from "../src/utils/errors.js";

function createInMemoryWalletDb(initialBalance = 0n, limits?: {
  daily?: bigint | null;
  monthly?: bigint | null;
}) {
  const wallet = {
    id: "wallet-1",
    tenantId: "tenant-1",
    balanceMicroUsd: initialBalance,
    reservedMicroUsd: 0n,
    currency: "USD",
    dailySpendLimitMicroUsd: limits?.daily ?? null,
    monthlySpendLimitMicroUsd: limits?.monthly ?? null,
    lowBalanceThresholdMicroUsd: 1_000_000n,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const transactions: Array<{
    id: string;
    walletId: string;
    tenantId: string;
    type: string;
    status: string;
    amountMicroUsd: bigint;
    balanceAfterMicroUsd: bigint;
    currency: string;
    idempotencyKey: string;
    referenceId: string | null;
    metadata: unknown;
    createdAt: Date;
  }> = [];

  const txClient = {
    wallet: {
      upsert: vi.fn(
        async (args?: {
          update?: { balanceMicroUsd?: { increment?: bigint } };
        }) => {
          if (args?.update?.balanceMicroUsd?.increment) {
            wallet.balanceMicroUsd += args.update.balanceMicroUsd.increment;
          }
          return { ...wallet };
        }
      ),
      findUnique: vi.fn(async ({ where }: { where: { tenantId: string } }) =>
        where.tenantId === wallet.tenantId ? { ...wallet } : null
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { tenantId: string } }) => {
        if (where.tenantId !== wallet.tenantId) {
          throw new Error("Wallet not found");
        }
        return { ...wallet };
      }),
      create: vi.fn(async () => ({ ...wallet })),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: {
            id?: string;
            tenantId?: string;
            balanceMicroUsd?: { gte: bigint };
            reservedMicroUsd?: { gte: bigint };
          };
          data: {
            balanceMicroUsd?: { increment?: bigint; decrement?: bigint };
            reservedMicroUsd?: { increment?: bigint; decrement?: bigint };
          };
        }) => {
          if (where.id && where.id !== wallet.id) return { count: 0 };
          if (where.tenantId && where.tenantId !== wallet.tenantId) return { count: 0 };
          if (
            where.balanceMicroUsd?.gte !== undefined &&
            wallet.balanceMicroUsd < where.balanceMicroUsd.gte
          ) {
            return { count: 0 };
          }
          if (
            where.reservedMicroUsd?.gte !== undefined &&
            wallet.reservedMicroUsd < where.reservedMicroUsd.gte
          ) {
            return { count: 0 };
          }

          if (data.balanceMicroUsd?.increment) {
            wallet.balanceMicroUsd += data.balanceMicroUsd.increment;
          }
          if (data.balanceMicroUsd?.decrement) {
            wallet.balanceMicroUsd -= data.balanceMicroUsd.decrement;
          }
          if (data.reservedMicroUsd?.increment) {
            wallet.reservedMicroUsd += data.reservedMicroUsd.increment;
          }
          if (data.reservedMicroUsd?.decrement) {
            wallet.reservedMicroUsd -= data.reservedMicroUsd.decrement;
          }
          return { count: 1 };
        }
      ),
      update: vi.fn(
        async ({
          data,
        }: {
          data: {
            balanceMicroUsd?: { increment?: bigint; decrement?: bigint };
            reservedMicroUsd?: { increment?: bigint; decrement?: bigint };
          };
        }) => {
          if (data.balanceMicroUsd?.increment) {
            wallet.balanceMicroUsd += data.balanceMicroUsd.increment;
          }
          if (data.balanceMicroUsd?.decrement) {
            wallet.balanceMicroUsd -= data.balanceMicroUsd.decrement;
          }
          if (data.reservedMicroUsd?.increment) {
            wallet.reservedMicroUsd += data.reservedMicroUsd.increment;
          }
          if (data.reservedMicroUsd?.decrement) {
            wallet.reservedMicroUsd -= data.reservedMicroUsd.decrement;
          }
          return { ...wallet };
        }
      ),
    },
    walletTransaction: {
      findUnique: vi.fn(
        async ({ where }: { where: { idempotencyKey: string } }) =>
          transactions.find((t) => t.idempotencyKey === where.idempotencyKey) ??
          null
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const entry = {
          id: `tx-${transactions.length + 1}`,
          walletId: String(data.walletId),
          tenantId: String(data.tenantId),
          type: String(data.type),
          status: String(data.status),
          amountMicroUsd: data.amountMicroUsd as bigint,
          balanceAfterMicroUsd: data.balanceAfterMicroUsd as bigint,
          currency: String(data.currency),
          idempotencyKey: String(data.idempotencyKey),
          referenceId: (data.referenceId as string | null) ?? null,
          metadata: data.metadata ?? null,
          createdAt: new Date(),
        };
        transactions.push(entry);
        return entry;
      }),
      aggregate: vi.fn(async () => {
        const total = transactions
          .filter((t) => t.type === "USAGE_DEBIT")
          .reduce((acc, t) => acc + t.amountMicroUsd, 0n);
        return { _sum: { amountMicroUsd: total } };
      }),
      findMany: vi.fn(async () => [...transactions]),
      count: vi.fn(async () => transactions.length),
    },
  };

  const prisma = {
    ...txClient,
    $transaction: vi.fn(async (fn: (tx: typeof txClient) => Promise<unknown>) =>
      fn(txClient)
    ),
  };

  const databaseService = {
    getClient: () => prisma,
  } as unknown as DatabaseService;

  return { databaseService, wallet, transactions };
}

describe("Billing micro-dollar math & WalletService", () => {
  it("computes micro-dollar token charges with integer arithmetic and ceiling rounding", () => {
    expect(ceilDivBigInt(1n, 1_000_000n)).toBe(1n);
    expect(ceilDivBigInt(1_000_000n, 1_000_000n)).toBe(1n);

    // 1,000 input tokens at $0.15/1M + 500 output tokens at $0.60/1M
    // = 150 + 300 = 450 micro-USD ($0.000450)
    const charge = calculateTokenChargeMicroUsd({
      inputTokens: 1000,
      outputTokens: 500,
      inputPricePerMillionMicroUsd: 150_000n,
      outputPricePerMillionMicroUsd: 600_000n,
    });
    expect(charge).toBe(450n);
    expect(microUsdToUsdString(charge)).toBe("0.000450");
  });

  it("credits wallet idempotently without double-crediting duplicate keys", async () => {
    const { databaseService, wallet } = createInMemoryWalletDb(0n);
    const service = new WalletService(new WalletRepository(databaseService));

    const first = await service.creditWallet({
      tenantId: "tenant-1",
      type: "CREDIT_PURCHASE",
      amountMicroUsd: 5_000_000n,
      idempotencyKey: "pay:order-1",
    });

    const duplicate = await service.creditWallet({
      tenantId: "tenant-1",
      type: "CREDIT_PURCHASE",
      amountMicroUsd: 5_000_000n,
      idempotencyKey: "pay:order-1",
    });

    expect(first.transaction.id).toBeDefined();
    expect(duplicate.transaction.id).toBe(first.transaction.id);
    expect(wallet.balanceMicroUsd).toBe(5_000_000n);
  });

  it("rejects reservation when available balance is insufficient", async () => {
    const { databaseService } = createInMemoryWalletDb(500n);
    const service = new WalletService(new WalletRepository(databaseService));

    await expect(
      service.reserveForExecution("tenant-1", 1000n)
    ).rejects.toBeInstanceOf(InsufficientCreditsError);
  });

  it("prevents concurrent reservations from overspending wallet balance", async () => {
    const { databaseService, wallet } = createInMemoryWalletDb(1000n);
    const service = new WalletService(new WalletRepository(databaseService));

    const results = await Promise.allSettled([
      service.reserveForExecution("tenant-1", 700n),
      service.reserveForExecution("tenant-1", 700n),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(wallet.balanceMicroUsd).toBe(300n);
    expect(wallet.reservedMicroUsd).toBe(700n);
  });

  it("enforces daily spend limits before reserving credits", async () => {
    const { databaseService, transactions } = createInMemoryWalletDb(
      10_000_000n,
      { daily: 1000n }
    );
    transactions.push({
      id: "tx-prev",
      walletId: "wallet-1",
      tenantId: "tenant-1",
      type: "USAGE_DEBIT",
      status: "COMPLETED",
      amountMicroUsd: -800n,
      balanceAfterMicroUsd: 9_999_200n,
      currency: "USD",
      idempotencyKey: "usage:prev",
      referenceId: null,
      metadata: null,
      createdAt: new Date(),
    });

    const service = new WalletService(new WalletRepository(databaseService));

    await expect(
      service.reserveForExecution("tenant-1", 300n)
    ).rejects.toBeInstanceOf(SpendingLimitExceededError);
  });

  it("settles reservation and refunds unused reserved credits", async () => {
    const { databaseService, wallet } = createInMemoryWalletDb(1000n);
    const service = new WalletService(new WalletRepository(databaseService));

    await service.reserveForExecution("tenant-1", 600n);
    expect(wallet.balanceMicroUsd).toBe(400n);
    expect(wallet.reservedMicroUsd).toBe(600n);

    const settlement = await service.settleExecution({
      tenantId: "tenant-1",
      reservedMicroUsd: 600n,
      actualChargeMicroUsd: 250n,
      idempotencyKey: "usage:req-1",
      referenceId: "req-1",
    });

    expect(settlement.transaction.id).toBeDefined();
    expect(wallet.balanceMicroUsd).toBe(750n);
    expect(wallet.reservedMicroUsd).toBe(0n);

    // Retrying settlement with same idempotencyKey must not double-debit
    const retrySettlement = await service.settleExecution({
      tenantId: "tenant-1",
      reservedMicroUsd: 600n,
      actualChargeMicroUsd: 250n,
      idempotencyKey: "usage:req-1",
      referenceId: "req-1",
    });
    expect(retrySettlement.transaction.id).toBe(settlement.transaction.id);
    expect(wallet.balanceMicroUsd).toBe(750n);
  });
});
