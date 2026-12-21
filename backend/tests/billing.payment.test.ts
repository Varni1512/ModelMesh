import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import {
  RazorpayPaymentAdapter,
  StripePaymentAdapter,
} from "../src/modules/billing/payment.interface.js";
import { PaymentService } from "../src/modules/billing/payment.service.js";
import type { WalletService } from "../src/modules/billing/wallet.service.js";
import { UnauthorizedError } from "../src/utils/errors.js";

describe("Payment gateway verification, idempotency, and billing API RBAC", () => {
  it("verifies Stripe HMAC-SHA256 webhook signatures and rejects invalid signatures", () => {
    const secret = "whsec_test_stripe_secret";
    const adapter = new StripePaymentAdapter(secret);
    const payload = JSON.stringify({
      id: "evt_1",
      type: "payment_intent.succeeded",
      data: { object: { id: "pi_mm_123", latest_charge: "ch_123" } },
    });

    const timestamp = "1700000000";
    const sig = crypto
      .createHmac("sha256", secret)
      .update(`${timestamp}.${payload}`)
      .digest("hex");

    expect(adapter.verifyWebhookSignature(payload, `t=${timestamp},v1=${sig}`)).toBe(true);
    expect(adapter.verifyWebhookSignature(payload, `t=${timestamp},v1=deadbeef`)).toBe(false);
    expect(new StripePaymentAdapter("").verifyWebhookSignature(payload, `t=${timestamp},v1=${sig}`)).toBe(false);
  });

  it("verifies Razorpay HMAC-SHA256 webhook signatures", () => {
    const secret = "rzp_test_secret";
    const adapter = new RazorpayPaymentAdapter(secret);
    const payload = JSON.stringify({
      event_id: "evt_rzp_1",
      event: "payment.captured",
      payload: { payment: { entity: { id: "pay_123", order_id: "order_mm_123" } } },
    });

    const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
    expect(adapter.verifyWebhookSignature(payload, sig)).toBe(true);
    expect(adapter.verifyWebhookSignature(payload, "invalid")).toBe(false);
  });

  it("processes Stripe webhook idempotently and never double-credits wallet", async () => {
    const secret = "whsec_test_secret";
    const adapter = new StripePaymentAdapter(secret);

    const orderStore = {
      id: "order-uuid-1",
      tenantId: "tenant-1",
      provider: "STRIPE" as const,
      externalOrderId: "pi_mm_test_1",
      externalPaymentId: null as string | null,
      amountMicroUsd: 10_000_000n,
      currency: "USD",
      status: "CREATED" as "CREATED" | "VERIFIED",
      idempotencyKey: "topup-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const prismaMock = {
      paymentOrder: {
        findUnique: vi.fn(async ({ where }: { where: { externalOrderId?: string } }) =>
          where.externalOrderId === orderStore.externalOrderId ? { ...orderStore } : null
        ),
        update: vi.fn(async ({ data }: { data: { status: "VERIFIED"; externalPaymentId?: string } }) => {
          orderStore.status = data.status;
          if (data.externalPaymentId) {
            orderStore.externalPaymentId = data.externalPaymentId;
          }
          return { ...orderStore };
        }),
      },
    } as unknown as PrismaClient;

    const walletService = {
      creditWallet: vi.fn(async () => ({
        wallet: {},
        transaction: { id: "tx-1" },
        alreadyProcessed: false,
      })),
    } as unknown as WalletService;

    const paymentService = new PaymentService(prismaMock, walletService, [adapter]);

    const payload = JSON.stringify({
      id: "evt_1",
      type: "payment_intent.succeeded",
      data: { object: { id: "pi_mm_test_1", latest_charge: "ch_1" } },
    });
    const timestamp = "1700000000";
    const sig = crypto
      .createHmac("sha256", secret)
      .update(`${timestamp}.${payload}`)
      .digest("hex");

    const first = await paymentService.handleWebhook("STRIPE", payload, `t=${timestamp},v1=${sig}`);
    expect(first.alreadyProcessed).toBe(false);
    expect(first.order.status).toBe("VERIFIED");
    expect(walletService.creditWallet).toHaveBeenCalledTimes(1);

    // Duplicate webhook delivery
    const second = await paymentService.handleWebhook("STRIPE", payload, `t=${timestamp},v1=${sig}`);
    expect(second.alreadyProcessed).toBe(true);
    expect(walletService.creditWallet).toHaveBeenCalledTimes(1);

    // Forged signature rejected
    await expect(
      paymentService.handleWebhook("STRIPE", payload, `t=${timestamp},v1=forged`)
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("enforces authentication on /api/v1/billing/wallet and disables payment endpoints in Free Beta", async () => {
    const app = createApp();
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    try {
      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${port}`;

      const walletRes = await fetch(`${base}/api/v1/billing/wallet`);
      expect(walletRes.status).toBe(401);

      // Payment webhooks, top-ups, and paid subscription checkouts are NOT registered
      // (unauthenticated requests hit dashboardAuthMiddleware -> 401 instead of a public webhook)
      const stripeWebhook = await fetch(`${base}/api/v1/billing/webhooks/stripe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      expect(stripeWebhook.status).toBe(401);

      const razorpayWebhook = await fetch(`${base}/api/v1/billing/webhooks/razorpay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      expect(razorpayWebhook.status).toBe(401);

      const topUp = await fetch(`${base}/api/v1/billing/wallet/top-up`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      expect(topUp.status).toBe(401);

      const subscribe = await fetch(`${base}/api/v1/billing/subscription`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      expect(subscribe.status).toBe(401);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
});
