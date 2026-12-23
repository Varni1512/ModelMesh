import type { Request, Response } from "express";
import { z } from "zod";
import type { AuthContext } from "../modules/auth/auth.types.js";
import type { ChatService } from "../services/chat.service.js";
import { ValidationError } from "../utils/errors.js";

const MAX_MESSAGES = 50;
const MAX_MESSAGE_CONTENT_LENGTH = 32_000;
const MAX_TOTAL_CONTENT_LENGTH = 100_000;

const routingStrategySchema = z.enum([
  "cost_optimized",
  "latency_optimized",
  "availability_optimized",
  "balanced",
  "explicit",
]);

const modelCapabilitySchema = z.enum([
  "text",
  "streaming",
  "structured_output",
  "tool_calling",
  "vision",
]);

const strategyWeightsSchema = z
  .object({
    cost: z.number().min(0).max(1).optional(),
    latency: z.number().min(0).max(1).optional(),
    availability: z.number().min(0).max(1).optional(),
  })
  .refine(
    (w) => (w.cost ?? 0) + (w.latency ?? 0) + (w.availability ?? 0) > 0,
    {
      message: "At least one routing weight must be greater than 0.",
    }
  );

const routingOptionsSchema = z.object({
  strategy: routingStrategySchema.optional(),
  preferredProvider: z.string().trim().min(1).max(50).optional(),
  preferredModel: z.string().trim().min(1).max(128).optional(),
  maxEstimatedCost: z
    .number()
    .min(0, "maxEstimatedCost must be non-negative.")
    .optional(),
  maxLatencyMs: z
    .number()
    .positive("maxLatencyMs must be positive.")
    .max(120_000, "maxLatencyMs cannot exceed 120000ms.")
    .optional(),
  fallbackEligible: z.boolean().optional(),
  providerPriority: z
    .array(z.string().trim().min(1).max(50))
    .max(20)
    .optional(),
  requiredCapabilities: z.array(modelCapabilitySchema).max(5).optional(),
  weights: strategyWeightsSchema.optional(),
});

const chatMessageSchema = z.object({
  role: z.enum(["system", "user", "assistant"]),
  content: z
    .string()
    .trim()
    .min(1, "Message content cannot be empty.")
    .max(
      MAX_MESSAGE_CONTENT_LENGTH,
      `Message content cannot exceed ${MAX_MESSAGE_CONTENT_LENGTH} characters.`
    ),
});

export const chatCompletionRequestSchema = z
  .object({
    provider: z
      .string()
      .trim()
      .min(1, "Provider must not be empty.")
      .max(50, "Provider identifier is too long.")
      .optional(),
    model: z
      .string()
      .trim()
      .min(1, "Model must not be empty.")
      .max(128, "Model identifier is too long.")
      .optional(),
    system: z
      .string()
      .trim()
      .min(1, "System prompt must not be empty.")
      .max(MAX_MESSAGE_CONTENT_LENGTH, `System prompt cannot exceed ${MAX_MESSAGE_CONTENT_LENGTH} characters.`)
      .optional(),
    messages: z
      .array(chatMessageSchema)
      .min(1, "At least one message is required.")
      .max(MAX_MESSAGES, `Message count cannot exceed ${MAX_MESSAGES}.`),
    temperature: z
      .number()
      .min(0, "Temperature must be at least 0.")
      .max(2, "Temperature must be at most 2.")
      .optional(),
    maxTokens: z
      .number()
      .int("maxTokens must be an integer.")
      .min(1, "maxTokens must be at least 1.")
      .max(32_768, "maxTokens cannot exceed 32768.")
      .optional(),
    max_tokens: z
      .number()
      .int("max_tokens must be an integer.")
      .min(1, "max_tokens must be at least 1.")
      .max(32_768, "max_tokens cannot exceed 32768.")
      .optional(),
    routingStrategy: routingStrategySchema.optional(),
    routing: routingOptionsSchema.optional(),
    stream: z.boolean().optional(),
    cache: z
      .object({
        bypass: z.boolean().optional(),
      })
      .optional(),
  })
  .refine(
    (data) => {
      const totalChars = data.messages.reduce(
        (sum, msg) => sum + msg.content.length,
        0
      );
      return totalChars <= MAX_TOTAL_CONTENT_LENGTH;
    },
    {
      message: `Total message content cannot exceed ${MAX_TOTAL_CONTENT_LENGTH} characters.`,
      path: ["messages"],
    }
  );

export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  public createCompletion = async (
    req: Request,
    res: Response
  ): Promise<void> => {
    const parsed = chatCompletionRequestSchema.safeParse(req.body);

    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        path: issue.path.join(".") || "body",
        message: issue.message,
      }));
      throw new ValidationError("Invalid chat completion request.", details);
    }

    const bypassHeader = req.header("x-cache-bypass")?.trim().toLowerCase();
    const cacheBypass =
      parsed.data.cache?.bypass === true ||
      bypassHeader === "true" ||
      bypassHeader === "1";

    const auth = res.locals.auth as AuthContext | undefined;
    const tenantId = auth?.tenantId;
    const apiKeyId =
      auth?.authenticationType === "api_key" ? auth.apiKeyId : undefined;
    const accountMode =
      auth?.authenticationType === "api_key" ? auth.accountMode : undefined;
    const allowedModels =
      auth?.authenticationType === "api_key" ? auth.allowedModels : undefined;
    const defaultRoutingStrategy =
      auth?.authenticationType === "api_key"
        ? auth.defaultRoutingStrategy
        : undefined;

    const clientId =
      tenantId ??
      (typeof res.locals.clientId === "string"
        ? res.locals.clientId
        : undefined);
    const requestId =
      typeof res.locals.requestId === "string"
        ? res.locals.requestId
        : undefined;

    const resolvedProvider = parsed.data.provider ?? "auto";
    const resolvedModel =
      parsed.data.model ?? (resolvedProvider === "auto" ? "auto" : "default");
    const resolvedMaxTokens = parsed.data.maxTokens ?? parsed.data.max_tokens;
    const resolvedMessages = parsed.data.system
      ? [
          { role: "system" as const, content: parsed.data.system },
          ...parsed.data.messages,
        ]
      : parsed.data.messages;

    const result = await this.chatService.createCompletion({
      provider: resolvedProvider,
      model: resolvedModel,
      messages: resolvedMessages,
      ...(parsed.data.temperature !== undefined
        ? { temperature: parsed.data.temperature }
        : {}),
      ...(resolvedMaxTokens !== undefined ? { maxTokens: resolvedMaxTokens } : {}),
      ...(parsed.data.routingStrategy !== undefined
        ? { routingStrategy: parsed.data.routingStrategy }
        : {}),
      ...(parsed.data.routing !== undefined
        ? { routing: parsed.data.routing }
        : {}),
      ...(parsed.data.stream !== undefined
        ? { stream: parsed.data.stream }
        : {}),
      ...(defaultRoutingStrategy !== undefined
        ? { defaultRoutingStrategy }
        : {}),
      ...(tenantId ? { tenantId } : {}),
      ...(apiKeyId ? { apiKeyId } : {}),
      ...(accountMode !== undefined ? { accountMode } : {}),
      ...(allowedModels !== undefined ? { allowedModels } : {}),
      ...(clientId ? { clientId } : {}),
      ...(requestId ? { requestId } : {}),
      ...(cacheBypass ? { cache: { bypass: true } } : {}),
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  };
}
