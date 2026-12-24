import OpenAI, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
  UnprocessableEntityError,
} from "openai";
import type {
  ChatCompletionResponse,
  ProviderCompletionRequest,
  ProviderId,
  StandardProviderConfig,
} from "../../../types/llm.types.js";
import {
  ProviderAuthenticationError,
  ProviderBadRequestError,
  ProviderModelUnavailableError,
  ProviderQuotaExceededError,
  ProviderRateLimitError,
  ProviderServiceError,
  ProviderTimeoutError,
} from "../../../utils/errors.js";
import type {
  DiscoveredProviderModel,
  LLMProvider,
} from "../interfaces/llm-provider.interface.js";

export interface OpenAIClientLike {
  chat: {
    completions: {
      create: OpenAI["chat"]["completions"]["create"];
    };
  };
  models?: {
    list: OpenAI["models"]["list"];
  };
}

/**
 * Adapter for OpenAI's Chat Completions API.
 * Normalizes OpenAI SDK requests, responses, and errors into ModelMesh's common format.
 */
export class OpenAIAdapter implements LLMProvider {
  public readonly providerId: ProviderId = "openai";
  private readonly client: OpenAIClientLike;
  private readonly defaultModel: string;
  private readonly timeoutMs: number;

  constructor(config: StandardProviderConfig, client?: OpenAIClientLike) {
    this.defaultModel = config.defaultModel;
    this.timeoutMs = config.timeoutMs;
    this.client =
      client ??
      new OpenAI({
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
      const chatInclude = /^(gpt-|o1|o3|o4|chatgpt-)/i;
      const chatExclude = /(instruct|realtime|audio|transcribe|tts|image|search|diarize)/i;
      const models: DiscoveredProviderModel[] = [];

      for (const item of response.data ?? []) {
        const id = item.id?.trim();
        if (!id || !chatInclude.test(id) || chatExclude.test(id)) {
          continue;
        }
        models.push({
          providerId: this.providerId,
          modelId: id,
          displayName: id,
          capabilities: ["text", "streaming", "structured_output", "tool_calling"],
          inputModalities: ["text"],
          outputModalities: ["text"],
          contextWindow: 128_000,
          maxOutputTokens: 16_384,
          supportsStreaming: true,
          supportsToolCalling: true,
          lifecycleStatus: "ACTIVE",
          availabilityStatus: "AVAILABLE",
          freeTierStatus: "PAID",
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
    if (error instanceof APIError) {
      console.error(
        JSON.stringify({
          event: "provider.sdk.error",
          provider: this.providerId,
          status: error.status,
          code: error.code ?? undefined,
          type: error.type ?? undefined,
        })
      );
    }

    if (
      error instanceof AuthenticationError ||
      error instanceof PermissionDeniedError
    ) {
      return new ProviderAuthenticationError(this.providerId);
    }

    if (error instanceof RateLimitError) {
      if (this.isQuotaExhaustedError(error)) {
        return new ProviderQuotaExceededError(this.providerId);
      }

      return new ProviderRateLimitError(
        this.providerId,
        this.parseRetryAfterMs(error)
      );
    }

    if (
      error instanceof APIConnectionTimeoutError ||
      error instanceof APIUserAbortError
    ) {
      return new ProviderTimeoutError(this.providerId);
    }

    if (error instanceof NotFoundError) {
      return new ProviderModelUnavailableError(
        this.providerId,
        undefined,
        "Requested model was not found or is not accessible on OpenAI."
      );
    }

    if (
      error instanceof BadRequestError ||
      error instanceof UnprocessableEntityError
    ) {
      if (
        /model.*(not found|does not exist|not accessible|unsupported|access)/i.test(
          error.message
        )
      ) {
        return new ProviderModelUnavailableError(
          this.providerId,
          undefined,
          "Requested model was not found or is not accessible on OpenAI."
        );
      }
      return new ProviderBadRequestError(
        this.providerId,
        "OpenAI rejected the completion request parameters."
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

  private isQuotaExhaustedError(error: RateLimitError): boolean {
    const code = error.code?.toLowerCase();
    const type = error.type?.toLowerCase();
    if (
      code === "insufficient_quota" ||
      code === "credit_balance_exhausted" ||
      code === "billing_hard_limit_reached" ||
      type === "insufficient_quota"
    ) {
      return true;
    }

    return /insufficient[_\s]quota|credit balance|no credits remaining|billing/i.test(
      error.message
    );
  }
}
