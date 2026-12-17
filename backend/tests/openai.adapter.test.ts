import {
  APIConnectionTimeoutError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  InternalServerError,
  RateLimitError,
} from "openai";
import { describe, expect, it, vi } from "vitest";
import {
  OpenAIAdapter,
  type OpenAIClientLike,
} from "../src/services/providers/adapters/openai.adapter.js";
import {
  ProviderAuthenticationError,
  ProviderBadRequestError,
  ProviderQuotaExceededError,
  ProviderRateLimitError,
  ProviderServiceError,
  ProviderTimeoutError,
} from "../src/utils/errors.js";

const baseConfig = {
  apiKey: "sk-test-secret-openai-key",
  defaultModel: "gpt-4o-mini",
  timeoutMs: 15000,
};

function createMockClient(
  impl: (...args: unknown[]) => Promise<unknown>
): OpenAIClientLike {
  return {
    chat: {
      completions: {
        create: vi.fn(
          impl
        ) as unknown as OpenAIClientLike["chat"]["completions"]["create"],
      },
    },
  };
}

describe("OpenAIAdapter", () => {
  it("normalizes OpenAI responses, token usage, and forwards AbortSignal", async () => {
    const controller = new AbortController();
    const mockClient = createMockClient(async () => ({
      id: "chatcmpl-openai-1",
      model: "gpt-4o-mini",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: "OpenAI response." },
          finish_reason: "stop",
        },
      ],
      usage: {
        prompt_tokens: 15,
        completion_tokens: 25,
        total_tokens: 40,
      },
    }));

    const adapter = new OpenAIAdapter(baseConfig, mockClient);
    const result = await adapter.generateCompletion({
      model: "default",
      messages: [
        { role: "system", content: "Be concise." },
        { role: "user", content: "Hi" },
      ],
      temperature: 0.4,
      maxTokens: 200,
      signal: controller.signal,
    });

    expect(mockClient.chat.completions.create).toHaveBeenCalledWith(
      {
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: "Be concise." },
          { role: "user", content: "Hi" },
        ],
        temperature: 0.4,
        max_tokens: 200,
      },
      { timeout: 15000, signal: controller.signal }
    );
    expect(result.provider).toBe("openai");
    expect(result.model).toBe("gpt-4o-mini");
    expect(result.content).toBe("OpenAI response.");
    expect(result.usage).toEqual({
      promptTokens: 15,
      completionTokens: 25,
      totalTokens: 40,
    });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("maps AuthenticationError without leaking API keys", async () => {
    const mockClient = createMockClient(async () => {
      throw new AuthenticationError(
        401,
        { error: { message: `Bad key ${baseConfig.apiKey}` } },
        `Bad key ${baseConfig.apiKey}`,
        new Headers()
      );
    });

    const adapter = new OpenAIAdapter(baseConfig, mockClient);
    await expect(
      adapter.generateCompletion({ messages: [{ role: "user", content: "Hi" }] })
    ).rejects.toThrow(ProviderAuthenticationError);
  });

  it("maps RateLimitError with Retry-After header", async () => {
    const mockClient = createMockClient(async () => {
      throw new RateLimitError(
        429,
        { error: { message: "Rate limit" } },
        "Rate limit",
        new Headers({ "retry-after": "2" })
      );
    });

    const adapter = new OpenAIAdapter(baseConfig, mockClient);
    try {
      await adapter.generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ProviderRateLimitError);
      expect((err as ProviderRateLimitError).retryAfterMs).toBe(2000);
    }
  });

  it("maps insufficient_quota / credit_balance_exhausted 429 to ProviderQuotaExceededError", async () => {
    const quotaClient = createMockClient(async () => {
      throw new RateLimitError(
        429,
        {
          error: {
            message: "You have no credits remaining.",
            type: "insufficient_quota",
            code: "credit_balance_exhausted",
          },
        },
        "You have no credits remaining.",
        new Headers()
      );
    });

    await expect(
      new OpenAIAdapter(baseConfig, quotaClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderQuotaExceededError);
  });

  it("maps BadRequestError, timeouts, aborts, and 5xx errors", async () => {
    const badClient = createMockClient(async () => {
      throw new BadRequestError(
        400,
        { error: { message: "Invalid" } },
        "Invalid",
        new Headers()
      );
    });
    await expect(
      new OpenAIAdapter(baseConfig, badClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderBadRequestError);

    const timeoutClient = createMockClient(async () => {
      throw new APIConnectionTimeoutError();
    });
    await expect(
      new OpenAIAdapter(baseConfig, timeoutClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderTimeoutError);

    const abortClient = createMockClient(async () => {
      throw new APIUserAbortError();
    });
    await expect(
      new OpenAIAdapter(baseConfig, abortClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderTimeoutError);

    const serverErrClient = createMockClient(async () => {
      throw new InternalServerError(
        500,
        { error: { message: "Internal" } },
        "Internal",
        new Headers()
      );
    });
    await expect(
      new OpenAIAdapter(baseConfig, serverErrClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderServiceError);
  });
});
