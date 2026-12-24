import Groq, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  NotFoundError,
  RateLimitError,
} from "groq-sdk";
import type {
  ChatCompletionResponse,
  GroqProviderConfig,
  ProviderCompletionRequest,
  ProviderId,
} from "../../../types/llm.types.js";
import {
  ProviderAuthenticationError,
  ProviderBadRequestError,
  ProviderModelUnavailableError,
  ProviderRateLimitError,
  ProviderServiceError,
  ProviderTimeoutError,
} from "../../../utils/errors.js";
import type {
  DiscoveredProviderModel,
  LLMProvider,
} from "../interfaces/llm-provider.interface.js";

export interface GroqClientLike {
  chat: {
    completions: {
      create: Groq["chat"]["completions"]["create"];
    };
  };
  models?: {
    list: Groq["models"]["list"];
  };
}

/**
 * Adapter for Groq's Chat Completions API.
 * Normalizes Groq SDK requests, responses, and errors into ModelMesh's common format.
 */
export class GroqAdapter implements LLMProvider {
  public readonly providerId: ProviderId = "groq";
  private readonly client: GroqClientLike;
  private readonly defaultModel: string;
  private readonly timeoutMs: number;

  constructor(config: GroqProviderConfig, client?: GroqClientLike) {
    this.defaultModel = config.defaultModel;
    this.timeoutMs = config.timeoutMs;
    this.client =
      client ??
      new Groq({
        apiKey: config.apiKey,
        timeout: config.timeoutMs,
      });
  }

  public getDefaultModel(): string {
    return this.defaultModel;
  }

  public async discoverModels(): Promise<DiscoveredProviderModel[]> {
    if (!this.client.models?.list) {
      return [];
    }
    try {
      const response = await this.client.models.list();
      const now = new Date().toISOString();
      const nonChatPattern = /(whisper|orpheus|prompt-guard|tts|safeguard)/i;
      const models: DiscoveredProviderModel[] = [];

      for (const item of response.data ?? []) {
        const id = item.id?.trim();
        if (!id || nonChatPattern.test(id)) {
          continue;
        }
        const rawItem = item as unknown as {
          active?: boolean;
          context_window?: number;
        };
        const active = rawItem.active !== false;
        const contextWindow =
          typeof rawItem.context_window === "number"
            ? rawItem.context_window
            : 131_072;

        models.push({
          providerId: this.providerId,
          modelId: id,
          displayName: id,
          capabilities: ["text", "streaming", "structured_output", "tool_calling"],
          inputModalities: ["text"],
          outputModalities: ["text"],
          contextWindow,
          maxOutputTokens: 16_384,
          supportsStreaming: true,
          supportsToolCalling: true,
          lifecycleStatus: active ? "ACTIVE" : "DEPRECATED",
          availabilityStatus: active ? "AVAILABLE" : "DEPRECATED",
          freeTierStatus: "NOT_CONFIRMED",
          discoveredAt: now,
        });
      }

      return models;
    } catch (error) {
      throw this.mapProviderError(error);
    }
  }

  public async generateCompletion(
    request: ProviderCompletionRequest
  ): Promise<ChatCompletionResponse> {
    const resolvedModel =
      !request.model || request.model === "default"
        ? this.defaultModel
        : request.model;

    const timeoutMs = request.timeoutMs ?? this.timeoutMs;
    const startTime = performance.now();

    try {
      const response = await this.client.chat.completions.create(
        {
          model: resolvedModel,
          messages: request.messages.map((msg) => ({
            role: msg.role,
            content: msg.content,
          })),
          ...(request.temperature !== undefined
            ? { temperature: request.temperature }
            : {}),
          ...(request.maxTokens !== undefined
            ? { max_tokens: request.maxTokens }
            : {}),
        },
        {
          timeout: timeoutMs,
          ...(request.signal ? { signal: request.signal } : {}),
        }
      );

      const latencyMs = Math.max(0, Math.round(performance.now() - startTime));
      const content = response.choices[0]?.message?.content ?? "";
      const promptTokens = response.usage?.prompt_tokens ?? 0;
      const completionTokens = response.usage?.completion_tokens ?? 0;
      const totalTokens =
        response.usage?.total_tokens ?? promptTokens + completionTokens;

      return {
        provider: this.providerId,
        model: response.model || resolvedModel,
        content,
        usage: {
          promptTokens,
          completionTokens,
          totalTokens,
        },
        latencyMs,
      };
    } catch (error) {
      throw this.mapProviderError(error);
    }
  }

  private mapProviderError(error: unknown): Error {
    if (error instanceof AuthenticationError) {
      return new ProviderAuthenticationError(this.providerId);
    }

    if (error instanceof RateLimitError) {
      const retryAfterMs = this.parseRetryAfterMs(error);
      return new ProviderRateLimitError(this.providerId, retryAfterMs);
    }

    if (
      error instanceof APIConnectionTimeoutError ||
      error instanceof APIUserAbortError
    ) {
      return new ProviderTimeoutError(this.providerId);
    }

    if (error instanceof BadRequestError) {
      if (
        /model.*(not found|does not exist|not accessible|decommissioned|deprecated|unsupported|access)/i.test(
          error.message
        )
      ) {
        return new ProviderModelUnavailableError(
          this.providerId,
          undefined,
          "Requested model was not found or is not accessible on Groq."
        );
      }
      return new ProviderBadRequestError(
        this.providerId,
        "Groq rejected the completion request parameters."
      );
    }

    if (error instanceof NotFoundError) {
      return new ProviderModelUnavailableError(
        this.providerId,
        undefined,
        "Requested model was not found or is not accessible on Groq."
      );
    }

    if (error instanceof APIConnectionError || error instanceof APIError) {
      return new ProviderServiceError(this.providerId);
    }

    if (error instanceof Error && error.name === "AbortError") {
      return new ProviderTimeoutError(this.providerId);
    }

    return new ProviderServiceError(this.providerId);
  }

  private parseRetryAfterMs(error: RateLimitError): number | undefined {
    const headerValue = error.headers?.get?.("retry-after");
    if (!headerValue) {
      return undefined;
    }

    const seconds = Number(headerValue);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.round(seconds * 1000);
    }

    const targetDateMs = Date.parse(headerValue);
    if (Number.isFinite(targetDateMs)) {
      const diffMs = targetDateMs - Date.now();
      return diffMs > 0 ? diffMs : undefined;
    }

    return undefined;
  }
}
