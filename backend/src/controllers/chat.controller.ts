import type { Request, Response } from "express";
import { z } from "zod";
import type { ChatService } from "../services/chat.service.js";
import { ValidationError } from "../utils/errors.js";

const MAX_MESSAGES = 50;
const MAX_MESSAGE_CONTENT_LENGTH = 32_000;
const MAX_TOTAL_CONTENT_LENGTH = 100_000;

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
      .min(1, "Provider is required.")
      .max(50, "Provider identifier is too long."),
    model: z
      .string()
      .trim()
      .min(1, "Model must not be empty.")
      .max(128, "Model identifier is too long.")
      .optional()
      .default("default"),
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

    const result = await this.chatService.createCompletion(parsed.data);

    res.status(200).json({
      success: true,
      data: result,
    });
  };
}
