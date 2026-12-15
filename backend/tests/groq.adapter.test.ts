import {
  APIConnectionTimeoutError,
  AuthenticationError,
  BadRequestError,
  InternalServerError,
  RateLimitError,
} from "groq-sdk";
import { describe, expect, it, vi } from "vitest";
import {
  GroqAdapter,
  type GroqClientLike,
} from "../src/services/providers/adapters/groq.adapter.js";
import {
  ProviderAuthenticationError,
  ProviderBadRequestError,
  ProviderRateLimitError,
  ProviderServiceError,
  ProviderTimeoutError,
} from "../src/utils/errors.js";

const baseConfig = {
  apiKey: "gsk_test_secret_key_do_not_leak",
  defaultModel: "llama-3.3-70b-versatile",
  timeoutMs: 15000,
};

function createMockClient(
  impl: (...args: unknown[]) => Promise<unknown>
): GroqClientLike {
  return {
    chat: {
      completions: {
        create: vi.fn(impl) as unknown as GroqClientLike["chat"]["completions"]["create"],
      },
    },
  };
}

describe("GroqAdapter", () => {
  it("normalizes Groq chat completion responses and resolves default model", async () => {
    const mockClient = createMockClient(async () => ({
      id: "chatcmpl-123",
      model: "llama-3.3-70b-versatile",
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: "Distributed systems coordinate independent nodes.",
          },
          finish_reason: "stop",
        },
      ],
      usage: {
        prompt_tokens: 24,
        completion_tokens: 18,
        total_tokens: 42,
      },
    }));

    const adapter = new GroqAdapter(baseConfig, mockClient);
    const result = await adapter.generateCompletion({
      model: "default",
      messages: [
        { role: "system", content: "You are a helpful assistant." },
        { role: "user", content: "Explain distributed systems." },
      ],
      temperature: 0.7,
      maxTokens: 500,
    });

    expect(mockClient.chat.completions.create).toHaveBeenCalledWith(
      {
        model: "llama-3.3-70b-versatile",
        messages: [
          { role: "system", content: "You are a helpful assistant." },
          { role: "user", content: "Explain distributed systems." },
        ],
        temperature: 0.7,
        max_tokens: 500,
      },
      { timeout: 15000 }
    );

    expect(result.provider).toBe("groq");
    expect(result.model).toBe("llama-3.3-70b-versatile");
    expect(result.content).toBe(
      "Distributed systems coordinate independent nodes."
    );
    expect(result.usage).toEqual({
      promptTokens: 24,
      completionTokens: 18,
      totalTokens: 42,
    });
    expect(typeof result.latencyMs).toBe("number");
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("uses an explicit model ID when provided", async () => {
    const mockClient = createMockClient(async () => ({
      model: "llama-3.1-8b-instant",
      choices: [{ message: { content: "ok" } }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }));

    const adapter = new GroqAdapter(baseConfig, mockClient);
    const result = await adapter.generateCompletion({
      model: "llama-3.1-8b-instant",
      messages: [{ role: "user", content: "Hi" }],
    });

    expect(mockClient.chat.completions.create).toHaveBeenCalledWith(
      {
        model: "llama-3.1-8b-instant",
        messages: [{ role: "user", content: "Hi" }],
      },
      { timeout: 15000 }
    );
    expect(result.model).toBe("llama-3.1-8b-instant");
  });

  it("maps Groq AuthenticationError without exposing API keys", async () => {
    const mockClient = createMockClient(async () => {
      throw new AuthenticationError(
        401,
        { error: { message: `Invalid API key: ${baseConfig.apiKey}` } },
        `Invalid API key: ${baseConfig.apiKey}`,
        new Headers()
      );
    });

    const adapter = new GroqAdapter(baseConfig, mockClient);

    await expect(
      adapter.generateCompletion({
        messages: [{ role: "user", content: "Hello" }],
      })
    ).rejects.toThrow(ProviderAuthenticationError);

    try {
      await adapter.generateCompletion({
        messages: [{ role: "user", content: "Hello" }],
      });
    } catch (err) {
      expect((err as Error).message).not.toContain(baseConfig.apiKey);
    }
  });

  it("maps Groq RateLimitError to ProviderRateLimitError", async () => {
    const mockClient = createMockClient(async () => {
      throw new RateLimitError(
        429,
        { error: { message: "Rate limit" } },
        "Rate limit",
        new Headers()
      );
    });

    const adapter = new GroqAdapter(baseConfig, mockClient);

    await expect(
      adapter.generateCompletion({
        messages: [{ role: "user", content: "Hello" }],
      })
    ).rejects.toThrow(ProviderRateLimitError);
  });

  it("maps Groq APIConnectionTimeoutError to ProviderTimeoutError", async () => {
    const mockClient = createMockClient(async () => {
      throw new APIConnectionTimeoutError();
    });

    const adapter = new GroqAdapter(baseConfig, mockClient);

    await expect(
      adapter.generateCompletion({
        messages: [{ role: "user", content: "Hello" }],
      })
    ).rejects.toThrow(ProviderTimeoutError);
  });

  it("maps Groq BadRequestError to ProviderBadRequestError", async () => {
    const mockClient = createMockClient(async () => {
      throw new BadRequestError(
        400,
        { error: { message: "Bad model" } },
        "Bad model",
        new Headers()
      );
    });

    const adapter = new GroqAdapter(baseConfig, mockClient);

    await expect(
      adapter.generateCompletion({
        messages: [{ role: "user", content: "Hello" }],
      })
    ).rejects.toThrow(ProviderBadRequestError);
  });

  it("maps Groq InternalServerError to ProviderServiceError", async () => {
    const mockClient = createMockClient(async () => {
      throw new InternalServerError(
        500,
        { error: { message: "Upstream failure" } },
        "Upstream failure",
        new Headers()
      );
    });

    const adapter = new GroqAdapter(baseConfig, mockClient);

    await expect(
      adapter.generateCompletion({
        messages: [{ role: "user", content: "Hello" }],
      })
    ).rejects.toThrow(ProviderServiceError);
  });
});
