import {
  type Content,
  type GenerateContentResult,
  type ModelParams,
  type SingleRequestOptions,
  GoogleGenerativeAI,
  GoogleGenerativeAIAbortError,
  GoogleGenerativeAIError,
  GoogleGenerativeAIFetchError,
  GoogleGenerativeAIRequestInputError,
} from "@google/generative-ai";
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

export interface GeminiModelLike {
  generateContent(
    request: {
      contents: Content[];
      generationConfig?: {
        temperature?: number;
        maxOutputTokens?: number;
      };
    },
    requestOptions?: SingleRequestOptions
  ): Promise<GenerateContentResult>;
}

export interface GeminiClientLike {
  getGenerativeModel(modelParams: ModelParams): GeminiModelLike;
}

/**
 * Adapter for Google Gemini's Generative AI SDK.
 * Normalizes Gemini requests, responses, token usage, and errors into ModelMesh's common format.
 */
export class GeminiAdapter implements LLMProvider {
  public readonly providerId: ProviderId = "gemini";
  private readonly client: GeminiClientLike;
  private readonly apiKey: string;
  private readonly defaultModel: string;
  private readonly timeoutMs: number;

  constructor(config: StandardProviderConfig, client?: GeminiClientLike) {
    this.apiKey = config.apiKey;
    this.defaultModel = config.defaultModel;
    this.timeoutMs = config.timeoutMs;
    this.client = client ?? new GoogleGenerativeAI(config.apiKey);
  }

  public getDefaultModel(): string {
    return this.defaultModel;
  }

  public async discoverModels(): Promise<DiscoveredProviderModel[]> {
    if (!this.apiKey) {
      return [];
    }
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(this.apiKey)}`,
      { signal: AbortSignal.timeout(Math.min(this.timeoutMs, 8000)) }
    );
    if (!resp.ok) {
      if (resp.status === 401 || resp.status === 403) {
        throw new ProviderAuthenticationError(this.providerId);
      }
      if (resp.status === 429) {
        throw new ProviderRateLimitError(this.providerId);
      }
      throw new ProviderServiceError(this.providerId);
    }

    const data = (await resp.json()) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        inputTokenLimit?: number;
        outputTokenLimit?: number;
        supportedGenerationMethods?: string[];
      }>;
    };
    const now = new Date().toISOString();
    const excludePattern = /(tts|image|embedding|aqa|imagen|veo)/i;
    const models: DiscoveredProviderModel[] = [];

    for (const item of data.models ?? []) {
      const rawName = item.name?.replace(/^models\//, "").trim();
      if (
        !rawName ||
        !rawName.includes("gemini") ||
        excludePattern.test(rawName) ||
        !(item.supportedGenerationMethods ?? []).includes("generateContent")
      ) {
        continue;
      }

      models.push({
        providerId: this.providerId,
        modelId: rawName,
        displayName: item.displayName?.trim() || rawName,
        capabilities: [
          "text",
          "streaming",
          "structured_output",
          "tool_calling",
          "vision",
        ],
        inputModalities: ["text", "image"],
        outputModalities: ["text"],
        contextWindow: item.inputTokenLimit ?? 1_000_000,
        maxOutputTokens: item.outputTokenLimit ?? 8_192,
        supportsStreaming: true,
        supportsToolCalling: true,
        lifecycleStatus: "ACTIVE",
        availabilityStatus: "AVAILABLE",
        freeTierStatus: "NOT_CONFIRMED",
        discoveredAt: now,
      });
    }

    return models;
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

    const contents: Content[] = request.messages
      .filter((msg) => msg.role !== "system")
      .map((msg) => ({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: msg.content }],
      }));

    if (contents.length === 0 && systemParts.length > 0) {
      contents.push({
        role: "user",
        parts: [{ text: systemParts.join("\n") }],
      });
    }

    try {
      const model = this.client.getGenerativeModel({
        model: resolvedModel,
        ...(systemParts.length > 0 && contents.length > 0
          ? { systemInstruction: systemParts.join("\n") }
          : {}),
      });

      const generationConfig =
        request.temperature !== undefined || request.maxTokens !== undefined
          ? {
              ...(request.temperature !== undefined
                ? { temperature: request.temperature }
                : {}),
              ...(request.maxTokens !== undefined
                ? { maxOutputTokens: request.maxTokens }
                : {}),
            }
          : undefined;

      const result = await model.generateContent(
        {
          contents,
          ...(generationConfig ? { generationConfig } : {}),
        },
        {
          timeout: timeoutMs,
          ...(request.signal ? { signal: request.signal } : {}),
        }
      );

      const latencyMs = Math.max(0, Math.round(performance.now() - startTime));
      const response = result.response;
      const content =
        response.candidates?.[0]?.content?.parts
          ?.map((part) => part.text ?? "")
          .join("") ?? "";

      const promptTokens = response.usageMetadata?.promptTokenCount ?? 0;
      const completionTokens =
        response.usageMetadata?.candidatesTokenCount ?? 0;
      const totalTokens =
        response.usageMetadata?.totalTokenCount ??
        promptTokens + completionTokens;

      return {
        provider: this.providerId,
        model: resolvedModel,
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
    if (error instanceof GoogleGenerativeAIAbortError) {
      return new ProviderTimeoutError(this.providerId);
    }

    if (error instanceof GoogleGenerativeAIRequestInputError) {
      return new ProviderBadRequestError(
        this.providerId,
        "Gemini rejected the completion request parameters."
      );
    }

    if (error instanceof GoogleGenerativeAIFetchError) {
      console.error(
        JSON.stringify({
          event: "provider.sdk.error",
          provider: this.providerId,
          status: error.status,
          statusText: error.statusText,
        })
      );

      const status = error.status;
      if (status === 401 || status === 403) {
        return new ProviderAuthenticationError(this.providerId);
      }
      if (status === 429) {
        if (/quota|billing|credit/i.test(error.message)) {
          return new ProviderQuotaExceededError(this.providerId);
        }
        return new ProviderRateLimitError(this.providerId);
      }
      if (status === 408 || status === 504) {
        return new ProviderTimeoutError(this.providerId);
      }
      if (
        status === 404 ||
        (status === 400 &&
          /model.*(not found|not supported|unavailable|access)/i.test(
            error.message
          ))
      ) {
        return new ProviderModelUnavailableError(
          this.providerId,
          undefined,
          "Requested model was not found or is not accessible on Gemini."
        );
      }
      if (status === 400 || status === 422) {
        return new ProviderBadRequestError(
          this.providerId,
          "Gemini rejected the completion request parameters."
        );
      }
      return new ProviderServiceError(this.providerId);
    }

    if (error instanceof Error && error.name === "AbortError") {
      return new ProviderTimeoutError(this.providerId);
    }

    if (error instanceof GoogleGenerativeAIError) {
      return new ProviderServiceError(this.providerId);
    }

    return new ProviderServiceError(this.providerId);
  }
}
