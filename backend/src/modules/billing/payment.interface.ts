/**
 * DISABLED IN FREE BETA MODE
 *
 * Payment gateway adapters (Stripe & Razorpay) are retained here in an isolated,
 * inactive module for potential future re-enablement. No payment provider is
 * instantiated, registered, or exposed in active routes during Free Beta.
 */
import crypto from "node:crypto";
import type { PaymentProvider } from "@prisma/client";
import { ValidationError } from "../../utils/errors.js";

export interface CreatePaymentOrderInput {
  orderId: string;
  tenantId: string;
  amountMicroUsd: bigint;
  currency: string;
  idempotencyKey: string;
}

export interface CreatePaymentOrderResult {
  externalOrderId: string;
  clientSecret?: string;
}

export interface PaymentWebhookEvent {
  eventId: string;
  externalOrderId: string;
  externalPaymentId?: string;
  status: "PAID" | "FAILED" | "REFUNDED";
}

export interface PaymentGatewayAdapter {
  readonly provider: PaymentProvider;
  createOrder(input: CreatePaymentOrderInput): Promise<CreatePaymentOrderResult>;
  verifyWebhookSignature(rawBody: string | Buffer, signatureHeader: string): boolean;
  parseWebhookEvent(rawBody: string | Buffer): PaymentWebhookEvent;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Stripe payment adapter with HMAC-SHA256 webhook signature verification (`t=...,v1=...`).
 */
export class StripePaymentAdapter implements PaymentGatewayAdapter {
  readonly provider: PaymentProvider = "STRIPE";

  constructor(private readonly webhookSecret?: string) {}

  async createOrder(input: CreatePaymentOrderInput): Promise<CreatePaymentOrderResult> {
    // Creates a pending payment intent identifier; wallet is only credited upon verified webhook.
    const externalOrderId = `pi_mm_${crypto.randomBytes(12).toString("hex")}`;
    return {
      externalOrderId,
      clientSecret: `${externalOrderId}_secret_${input.orderId.slice(0, 8)}`,
    };
  }

  verifyWebhookSignature(rawBody: string | Buffer, signatureHeader: string): boolean {
    if (!this.webhookSecret || this.webhookSecret.trim().length === 0) {
      return false;
    }
    if (!signatureHeader || signatureHeader.trim().length === 0) {
      return false;
    }

    const parts = signatureHeader.split(",").map((part) => part.trim());
    let timestamp = "";
    const signatures: string[] = [];

    for (const part of parts) {
      const [key, value] = part.split("=");
      if (key === "t" && value) {
        timestamp = value;
      } else if (key === "v1" && value) {
        signatures.push(value);
      }
    }

    if (!timestamp || signatures.length === 0) {
      return false;
    }

    const payloadString = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody;
    const signedPayload = `${timestamp}.${payloadString}`;
    const expected = crypto
      .createHmac("sha256", this.webhookSecret)
      .update(signedPayload)
      .digest("hex");

    return signatures.some((sig) => timingSafeEqualHex(sig, expected));
  }

  parseWebhookEvent(rawBody: string | Buffer): PaymentWebhookEvent {
    const payloadString = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(payloadString) as Record<string, unknown>;
    } catch {
      throw new ValidationError("Invalid Stripe webhook JSON payload.");
    }

    const eventId = typeof parsed.id === "string" ? parsed.id : "";
    const eventType = typeof parsed.type === "string" ? parsed.type : "";
    const dataObj =
      parsed.data && typeof parsed.data === "object"
        ? (parsed.data as Record<string, unknown>).object
        : undefined;
    const obj =
      dataObj && typeof dataObj === "object" ? (dataObj as Record<string, unknown>) : {};

    const externalOrderId =
      typeof obj.id === "string"
        ? obj.id
        : typeof obj.payment_intent === "string"
        ? obj.payment_intent
        : "";
    const externalPaymentId =
      typeof obj.latest_charge === "string"
        ? obj.latest_charge
        : typeof obj.id === "string"
        ? obj.id
        : undefined;

    if (!eventId || !externalOrderId) {
      throw new ValidationError("Stripe webhook payload missing event or order identifier.");
    }

    let status: PaymentWebhookEvent["status"] = "PAID";
    if (eventType.includes("failed") || eventType.includes("canceled")) {
      status = "FAILED";
    } else if (eventType.includes("refunded")) {
      status = "REFUNDED";
    } else if (!eventType.includes("succeeded") && !eventType.includes("paid")) {
      throw new ValidationError(`Unsupported Stripe webhook event type '${eventType}'.`);
    }

    return {
      eventId,
      externalOrderId,
      externalPaymentId,
      status,
    };
  }
}

/**
 * Razorpay payment adapter with HMAC-SHA256 webhook signature verification.
 */
export class RazorpayPaymentAdapter implements PaymentGatewayAdapter {
  readonly provider: PaymentProvider = "RAZORPAY";

  constructor(private readonly webhookSecret?: string) {}

  async createOrder(_input: CreatePaymentOrderInput): Promise<CreatePaymentOrderResult> {
    const externalOrderId = `order_mm_${crypto.randomBytes(12).toString("hex")}`;
    return {
      externalOrderId,
    };
  }

  verifyWebhookSignature(rawBody: string | Buffer, signatureHeader: string): boolean {
    if (!this.webhookSecret || this.webhookSecret.trim().length === 0) {
      return false;
    }
    if (!signatureHeader || signatureHeader.trim().length === 0) {
      return false;
    }

    const payloadString = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody;
    const expected = crypto
      .createHmac("sha256", this.webhookSecret)
      .update(payloadString)
      .digest("hex");

    return timingSafeEqualHex(signatureHeader.trim(), expected);
  }

  parseWebhookEvent(rawBody: string | Buffer): PaymentWebhookEvent {
    const payloadString = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(payloadString) as Record<string, unknown>;
    } catch {
      throw new ValidationError("Invalid Razorpay webhook JSON payload.");
    }

    const eventType = typeof parsed.event === "string" ? parsed.event : "";
    const payload =
      parsed.payload && typeof parsed.payload === "object"
        ? (parsed.payload as Record<string, unknown>)
        : {};
    const paymentWrapper =
      payload.payment && typeof payload.payment === "object"
        ? (payload.payment as Record<string, unknown>)
        : {};
    const entity =
      paymentWrapper.entity && typeof paymentWrapper.entity === "object"
        ? (paymentWrapper.entity as Record<string, unknown>)
        : {};

    const externalOrderId = typeof entity.order_id === "string" ? entity.order_id : "";
    const externalPaymentId = typeof entity.id === "string" ? entity.id : undefined;
    const eventId =
      typeof parsed.event_id === "string"
        ? parsed.event_id
        : externalPaymentId
        ? `rzp_${externalPaymentId}_${eventType}`
        : "";

    if (!eventId || !externalOrderId) {
      throw new ValidationError("Razorpay webhook payload missing order or payment identifier.");
    }

    let status: PaymentWebhookEvent["status"] = "PAID";
    if (eventType === "payment.failed") {
      status = "FAILED";
    } else if (eventType === "refund.processed") {
      status = "REFUNDED";
    } else if (eventType !== "payment.captured" && eventType !== "order.paid") {
      throw new ValidationError(`Unsupported Razorpay webhook event type '${eventType}'.`);
    }

    return {
      eventId,
      externalOrderId,
      externalPaymentId,
      status,
    };
  }
}
