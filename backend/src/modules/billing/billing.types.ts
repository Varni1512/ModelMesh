import type {
  BillingStatus,
  PaymentProvider,
  PaymentStatus,
  PrismaClient,
  ProviderType,
  SubscriptionStatus,
  WalletTransactionStatus,
  WalletTransactionType,
} from "@prisma/client";
import { DatabaseUnavailableError } from "../../utils/errors.js";

export type PrismaClientSource =
  | PrismaClient
  | { getClient(): PrismaClient | null };

export function resolvePrismaClient(source: PrismaClientSource): PrismaClient {
  if ("getClient" in source && typeof source.getClient === "function") {
    const client = source.getClient();
    if (!client) {
      throw new DatabaseUnavailableError();
    }
    return client;
  }
  return source as PrismaClient;
}

export const MICRO_USD_PER_USD = 1_000_000n;

export function microUsdToUsdString(microUsd: bigint): string {
  const negative = microUsd < 0n;
  const abs = negative ? -microUsd : microUsd;
  const whole = abs / MICRO_USD_PER_USD;
  const frac = (abs % MICRO_USD_PER_USD).toString().padStart(6, "0");
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

export function ceilDivBigInt(numerator: bigint, denominator: bigint): bigint {
  if (numerator <= 0n) return 0n;
  return (numerator + denominator - 1n) / denominator;
}

export function calculateTokenChargeMicroUsd(params: {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  inputPricePerMillionMicroUsd: bigint;
  outputPricePerMillionMicroUsd: bigint;
  cachedInputPricePerMillionMicroUsd?: bigint;
}): bigint {
  const input = BigInt(Math.max(0, params.inputTokens));
  const output = BigInt(Math.max(0, params.outputTokens));
  const cached = BigInt(Math.max(0, params.cachedInputTokens ?? 0));

  const rawTotal =
    input * params.inputPricePerMillionMicroUsd +
    output * params.outputPricePerMillionMicroUsd +
    cached * (params.cachedInputPricePerMillionMicroUsd ?? 0n);

  return ceilDivBigInt(rawTotal, MICRO_USD_PER_USD);
}

export interface SafeWallet {
  id: string;
  tenantId: string;
  balanceMicroUsd: string;
  balanceUsd: string;
  reservedMicroUsd: string;
  reservedUsd: string;
  currency: string;
  dailySpendLimitMicroUsd: string | null;
  monthlySpendLimitMicroUsd: string | null;
  lowBalanceThresholdMicroUsd: string;
  isLowBalance: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface SafeWalletTransaction {
  id: string;
  walletId: string;
  tenantId: string;
  type: WalletTransactionType;
  amountMicroUsd: string;
  amountUsd: string;
  currency: string;
  referenceId: string | null;
  idempotencyKey: string;
  status: WalletTransactionStatus;
  metadata: unknown;
  createdAt: Date;
}

export interface SafeProviderPricing {
  id: string;
  provider: ProviderType;
  model: string;
  inputPricePerMillionMicroUsd: string;
  outputPricePerMillionMicroUsd: string;
  cachedInputPricePerMillionMicroUsd: string;
  currency: string;
  version: string;
  effectiveFrom: Date;
  isActive: boolean;
}

export interface SafeBillingPlan {
  id: string;
  code: string;
  name: string;
  monthlyPriceMicroUsd: string;
  monthlyPriceUsd: string;
  includedCreditsMicroUsd: string;
  includedCreditsUsd: string;
  requestsPerMinute: number;
  features: unknown;
  isActive: boolean;
}

export interface SafeSubscription {
  id: string;
  tenantId: string;
  planId: string;
  planCode?: string;
  planName?: string;
  status: SubscriptionStatus;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
  canceledAt: Date | null;
  createdAt: Date;
}

export interface SafePaymentOrder {
  id: string;
  tenantId: string;
  provider: PaymentProvider;
  externalOrderId: string;
  externalPaymentId: string | null;
  amountMicroUsd: string;
  amountUsd: string;
  currency: string;
  status: PaymentStatus;
  createdAt: Date;
}

export interface BillingExecutionContext {
  billingStatus: BillingStatus;
  billableAmountMicroUsd: bigint;
  pricingVersion?: string;
  walletTransactionId?: string;
}
