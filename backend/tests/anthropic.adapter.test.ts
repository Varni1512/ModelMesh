import {
  APIConnectionTimeoutError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  InternalServerError,
  RateLimitError,
} from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import {
  AnthropicAdapter,
  type AnthropicClientLike,
} from "../src/services/providers/adapters/anthropic.adapter.js";
import {
  ProviderAuthenticationError,
  ProviderBadRequestError,
  ProviderQuotaExceededError,
  ProviderRateLimitError,
  ProviderServiceError,
  ProviderTimeoutError,
} from "../src/utils/errors.js";

const baseConfig = {
  apiKey: "sk-ant-test-secret-key",
  defaultModel: "claude-3-5-haiku-latest",
  timeoutMs: 15000,
};

function createMockClient(
  impl: (...args: unknown[]) => Promise<unknown>
): AnthropicClientLike {
  return {
    messages: {
      create: vi.fn(
        impl
      ) as unknown as AnthropicClientLike["messages"]["create"],
    },
  };
}

describe("AnthropicAdapter", () => {
  it("normalizes Anthropic responses, system prompt, token usage, and forwards AbortSignal", async () => {
    const controller = new AbortController();
    const mockClient = createMockClient(async () => ({
      id: "msg_1",
      model: "claude-3-5-haiku-latest",
      type: "message",
      role: "assistant",
      content: [{ type: "text", text: "Anthropic response." }],
      usage: {
        input_tokens: 18,
        output_tokens: 22,
      },
    }));

    const adapter = new AnthropicAdapter(baseConfig, mockClient);
    const result = await adapter.generateCompletion({
      model: "default",
      messages: [
        { role: "system", content: "Be concise." },
        { role: "user", content: "Explain circuit breakers." },
      ],
      temperature: 0.3,
      maxTokens: 256,
      signal: controller.signal,
    });

    expect(mockClient.messages.create).toHaveBeenCalledWith(
      {
        model: "claude-3-5-haiku-latest",
        max_tokens: 256,
        system: "Be concise.",
        messages: [{ role: "user", content: "Explain circuit breakers." }],
        temperature: 0.3,
      },
      { timeout: 15000, signal: controller.signal }
    );
    expect(result.provider).toBe("anthropic");
    expect(result.model).toBe("claude-3-5-haiku-latest");
    expect(result.content).toBe("Anthropic response.");
    expect(result.usage).toEqual({
      promptTokens: 18,
      completionTokens: 22,
      totalTokens: 40,
    });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("maps authentication, rate limit, bad request, timeout, abort, and 5xx errors", async () => {
    const authClient = createMockClient(async () => {
      throw new AuthenticationError(
        401,
        { error: { message: `Bad key ${baseConfig.apiKey}` } },
        `Bad key ${baseConfig.apiKey}`,
        new Headers()
      );
    });
    await expect(
      new AnthropicAdapter(baseConfig, authClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderAuthenticationError);

    const rateClient = createMockClient(async () => {
      throw new RateLimitError(
        429,
        { error: { message: "Rate limit" } },
        "Rate limit",
        new Headers({ "retry-after": "3" })
      );
    });
    try {
      await new AnthropicAdapter(baseConfig, rateClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ProviderRateLimitError);
      expect((err as ProviderRateLimitError).retryAfterMs).toBe(3000);
    }

    const billingClient = createMockClient(async () => {
      throw new BadRequestError(
        400,
        {
          error: {
            type: "invalid_request_error",
            message:
              "Your credit balance is too low to access the Anthropic API.",
          },
        },
        "Your credit balance is too low to access the Anthropic API.",
        new Headers()
      );
    });
    await expect(
      new AnthropicAdapter(baseConfig, billingClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderQuotaExceededError);

    const badClient = createMockClient(async () => {
      throw new BadRequestError(
        400,
        { error: { message: "Invalid" } },
        "Invalid",
        new Headers()
      );
    });
    await expect(
      new AnthropicAdapter(baseConfig, badClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderBadRequestError);

    const timeoutClient = createMockClient(async () => {
      throw new APIConnectionTimeoutError();
    });
    await expect(
      new AnthropicAdapter(baseConfig, timeoutClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderTimeoutError);

    const abortClient = createMockClient(async () => {
      throw new APIUserAbortError();
    });
    await expect(
      new AnthropicAdapter(baseConfig, abortClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderTimeoutError);

    const serverClient = createMockClient(async () => {
      throw new InternalServerError(
        500,
        { error: { message: "Server error" } },
        "Server error",
        new Headers()
      );
    });
    await expect(
      new AnthropicAdapter(baseConfig, serverClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderServiceError);
  });
});
