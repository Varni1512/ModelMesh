import Anthropic, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  GatewayTimeoutError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
  RequestTimeoutError,
  UnprocessableEntityError,
} from "@anthropic-ai/sdk";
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

const DEFAULT_ANTHROPIC_MAX_TOKENS = 1024;

export interface AnthropicClientLike {
  messages: {
    create: Anthropic["messages"]["create"];
  };
  models?: {
    list: Anthropic["models"]["list"];
  };
}

/**
 * Adapter for Anthropic's Messages API.
 * Normalizes Anthropic SDK requests, responses, token usage, and errors into ModelMesh's common format.
 */
export class AnthropicAdapter implements LLMProvider {
  public readonly providerId: ProviderId = "anthropic";
  private readonly client: AnthropicClientLike;
  private readonly defaultModel: string;
  private readonly timeoutMs: number;

  constructor(config: StandardProviderConfig, client?: AnthropicClientLike) {
    this.defaultModel = config.defaultModel;
    this.timeoutMs = config.timeoutMs;
    this.client =
      client ??
      new Anthropic({
        apiKey: config.apiKey,
        timeout: config.timeoutMs,
      });
  }

  public getDefaultModel(): string {
    return this.defaultModel;
  }

  public async discoverModels(): Promise<DiscoveredProviderModel[]> {
    const now = new Date().toISOString();
    if (this.client.models?.list) {
      try {
        const response = await this.client.models.list();
        const models: DiscoveredProviderModel[] = [];
        for (const item of response.data ?? []) {
          const id = item.id?.trim();
          if (!id) continue;
          models.push({
            providerId: this.providerId,
            modelId: id,
            displayName: (item as { display_name?: string }).display_name || id,
            capabilities: ["text", "streaming", "tool_calling", "vision"],
            inputModalities: ["text", "image"],
            outputModalities: ["text"],
            contextWindow: 200_000,
            maxOutputTokens: 8_192,
            supportsStreaming: true,
            supportsToolCalling: true,
            lifecycleStatus: "ACTIVE",
            availabilityStatus: "AVAILABLE",
            freeTierStatus: "PAID",
            discoveredAt: now,
          });
        }
        if (models.length > 0) {
          return models;
        }
      } catch (error) {
        const mapped = this.mapProviderError(error);
        if (mapped instanceof ProviderAuthenticationError) {
          throw mapped;
        }
      }
    }

    // Fallback to maintained Anthropic catalog when models.list is unavailable
    return [
      {
        providerId: this.providerId,
        modelId: "claude-3-5-haiku-latest",
        displayName: "Claude 3.5 Haiku (Anthropic)",
        capabilities: ["text", "streaming", "tool_calling", "vision"],
        inputModalities: ["text", "image"],
        outputModalities: ["text"],
        contextWindow: 200_000,
        maxOutputTokens: 8_192,
        supportsStreaming: true,
        supportsToolCalling: true,
        lifecycleStatus: "ACTIVE",
        availabilityStatus: "UNKNOWN",
        freeTierStatus: "PAID",
        discoveredAt: now,
      },
      {
        providerId: this.providerId,
        modelId: "claude-3-5-sonnet-latest",
        displayName: "Claude 3.5 Sonnet (Anthropic)",
        capabilities: ["text", "streaming", "tool_calling", "vision"],
        inputModalities: ["text", "image"],
        outputModalities: ["text"],
        contextWindow: 200_000,
        maxOutputTokens: 8_192,
        supportsStreaming: true,
        supportsToolCalling: true,
        lifecycleStatus: "ACTIVE",
        availabilityStatus: "UNKNOWN",
        freeTierStatus: "PAID",
        discoveredAt: now,
      },
    ];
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

    const systemParts = request.messages
      .filter((msg) => msg.role === "system")
      .map((msg) => msg.content);

    const conversationMessages = request.messages
      .filter(
        (msg): msg is { role: "user" | "assistant"; content: string } =>
          msg.role === "user" || msg.role === "assistant"
      )
      .map((msg) => ({
        role: msg.role,
        content: msg.content,
      }));

    if (conversationMessages.length === 0 && systemParts.length > 0) {
      conversationMessages.push({
        role: "user",
        content: systemParts.join("\n"),
      });
    }

    try {
      const response = await this.client.messages.create(
        {
          model: resolvedModel,
          max_tokens: request.maxTokens ?? DEFAULT_ANTHROPIC_MAX_TOKENS,
          ...(systemParts.length > 0 && conversationMessages.length > 0
            ? { system: systemParts.join("\n") }
            : {}),
          messages: conversationMessages,
          ...(request.temperature !== undefined
            ? { temperature: request.temperature }
            : {}),
        },
        {
          timeout: timeoutMs,
          ...(request.signal ? { signal: request.signal } : {}),
        }
      );

      const latencyMs = Math.max(0, Math.round(performance.now() - startTime));
      const content = response.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("");

      const promptTokens = response.usage?.input_tokens ?? 0;
      const completionTokens = response.usage?.output_tokens ?? 0;

      return {
        provider: this.providerId,
        model: response.model || resolvedModel,
        content,
        usage: {
          promptTokens,
          completionTokens,
          totalTokens: promptTokens + completionTokens,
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
      return new ProviderRateLimitError(
        this.providerId,
        this.parseRetryAfterMs(error)
      );
    }

    if (
      error instanceof APIConnectionTimeoutError ||
      error instanceof APIUserAbortError ||
      error instanceof RequestTimeoutError ||
      error instanceof GatewayTimeoutError
    ) {
      return new ProviderTimeoutError(this.providerId);
    }

    if (error instanceof NotFoundError) {
      return new ProviderModelUnavailableError(
        this.providerId,
        undefined,
        "Requested model was not found or is not accessible on Anthropic."
      );
    }

    if (
      error instanceof BadRequestError ||
      error instanceof UnprocessableEntityError
    ) {
      if (
        error instanceof BadRequestError &&
        /credit balance|billing|purchase credits|insufficient/i.test(
          error.message
        )
      ) {
        return new ProviderQuotaExceededError(this.providerId);
      }

      if (
        /model.*(not found|not accessible|unsupported)/i.test(error.message)
      ) {
        return new ProviderModelUnavailableError(
          this.providerId,
          undefined,
          "Requested model was not found or is not accessible on Anthropic."
        );
      }

      return new ProviderBadRequestError(
        this.providerId,
        "Anthropic rejected the completion request parameters."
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
