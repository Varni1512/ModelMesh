/**
 * DISABLED IN FREE BETA MODE
 *
 * PaymentService is retained here as an isolated, inactive module.
 * Payment order creation, webhook processing, and credit top-ups are
 * disabled during Free Beta.
 */
import crypto from "node:crypto";
import { PaymentProvider, PaymentStatus, PrismaClient } from "@prisma/client";
import type { PaymentOrder } from "@prisma/client";
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "../../utils/errors.js";
import {
  microUsdToUsdString,
  type PrismaClientSource,
  resolvePrismaClient,
  type SafePaymentOrder,
} from "./billing.types.js";
import type { PaymentGatewayAdapter } from "./payment.interface.js";
import type { WalletService } from "./wallet.service.js";

export interface CreateTopUpOrderInput {
  tenantId: string;
  provider: PaymentProvider;
  amountMicroUsd: bigint;
  currency?: string;
  idempotencyKey: string;
}

export interface CreateTopUpOrderResponse {
  order: SafePaymentOrder;
  clientSecret?: string;
}

export interface WebhookHandleResult {
  order: SafePaymentOrder;
  alreadyProcessed: boolean;
}

export class PaymentService {
  private readonly adapters = new Map<PaymentProvider, PaymentGatewayAdapter>();

  constructor(
    private readonly db: PrismaClientSource,
    private readonly walletService: WalletService,
    adapters: PaymentGatewayAdapter[]
  ) {
    for (const adapter of adapters) {
      this.adapters.set(adapter.provider, adapter);
    }
  }

  private get prisma(): PrismaClient {
    return resolvePrismaClient(this.db);
  }

  async createTopUpOrder(input: CreateTopUpOrderInput): Promise<CreateTopUpOrderResponse> {
    if (input.amountMicroUsd <= 0n) {
      throw new ValidationError("Top-up amount must be greater than zero.");
    }
    if (!input.idempotencyKey || input.idempotencyKey.trim().length === 0) {
      throw new ValidationError("Idempotency key is required for payment orders.");
    }

    const adapter = this.adapters.get(input.provider);
    if (!adapter) {
      throw new ValidationError(`Unsupported payment provider '${input.provider}'.`);
    }

    const existing = await this.prisma.paymentOrder.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });

    if (existing) {
      if (existing.tenantId !== input.tenantId) {
        throw new ConflictError("Idempotency key conflicts with another resource.");
      }
      return { order: this.toSafeOrder(existing) };
    }

    const orderId = crypto.randomUUID();
    const currency = (input.currency ?? "USD").toUpperCase();

    const gatewayResult = await adapter.createOrder({
      orderId,
      tenantId: input.tenantId,
      amountMicroUsd: input.amountMicroUsd,
      currency,
      idempotencyKey: input.idempotencyKey,
    });

    const created = await this.prisma.paymentOrder.create({
      data: {
        id: orderId,
        tenantId: input.tenantId,
        provider: input.provider,
        externalOrderId: gatewayResult.externalOrderId,
        amountMicroUsd: input.amountMicroUsd,
        currency,
        status: PaymentStatus.CREATED,
        idempotencyKey: input.idempotencyKey,
      },
    });

    return {
      order: this.toSafeOrder(created),
      clientSecret: gatewayResult.clientSecret,
    };
  }

  async handleWebhook(
    provider: PaymentProvider,
    rawBody: string | Buffer,
    signatureHeader: string
  ): Promise<WebhookHandleResult> {
    const adapter = this.adapters.get(provider);
    if (!adapter) {
      throw new ValidationError(`Unsupported payment provider '${provider}'.`);
    }

    const verified = adapter.verifyWebhookSignature(rawBody, signatureHeader);
    if (!verified) {
      throw new UnauthorizedError("Invalid payment webhook signature.");
    }

    const event = adapter.parseWebhookEvent(rawBody);

    const existingOrder = await this.prisma.paymentOrder.findUnique({
      where: { externalOrderId: event.externalOrderId },
    });

    if (!existingOrder) {
      throw new NotFoundError(
        `Payment order '${event.externalOrderId}' was not found.`
      );
    }

    if (existingOrder.provider !== provider) {
      throw new ConflictError("Payment order provider mismatch.");
    }

    // Idempotent handling for duplicate webhooks
    if (
      existingOrder.status === PaymentStatus.VERIFIED &&
      event.status === "PAID"
    ) {
      return {
        order: this.toSafeOrder(existingOrder),
        alreadyProcessed: true,
      };
    }

    if (event.status === "PAID") {
      // Credit wallet idempotently before/alongside marking VERIFIED
      await this.walletService.creditWallet({
        tenantId: existingOrder.tenantId,
        type: "CREDIT_PURCHASE",
        amountMicroUsd: existingOrder.amountMicroUsd,
        idempotencyKey: `pay:${existingOrder.id}`,
        referenceId: existingOrder.id,
        metadata: {
          provider: existingOrder.provider,
          externalOrderId: existingOrder.externalOrderId,
          externalPaymentId: event.externalPaymentId ?? null,
          eventId: event.eventId,
        },
      });

      const updated = await this.prisma.paymentOrder.update({
        where: { id: existingOrder.id },
        data: {
          status: PaymentStatus.VERIFIED,
          externalPaymentId: event.externalPaymentId ?? existingOrder.externalPaymentId,
        },
      });

      return {
        order: this.toSafeOrder(updated),
        alreadyProcessed: false,
      };
    }

    const nextStatus =
      event.status === "REFUNDED" ? PaymentStatus.REFUNDED : PaymentStatus.FAILED;

    const updated = await this.prisma.paymentOrder.update({
      where: { id: existingOrder.id },
      data: {
        status: nextStatus,
        externalPaymentId: event.externalPaymentId ?? existingOrder.externalPaymentId,
      },
    });

    return {
      order: this.toSafeOrder(updated),
      alreadyProcessed: false,
    };
  }

  toSafeOrder(order: PaymentOrder): SafePaymentOrder {
    return {
      id: order.id,
      tenantId: order.tenantId,
      provider: order.provider,
      externalOrderId: order.externalOrderId,
      externalPaymentId: order.externalPaymentId,
      amountMicroUsd: order.amountMicroUsd.toString(),
      amountUsd: microUsdToUsdString(order.amountMicroUsd),
      currency: order.currency,
      status: order.status,
      createdAt: order.createdAt,
    };
  }
}
