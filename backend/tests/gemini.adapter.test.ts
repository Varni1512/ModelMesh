import {
  GoogleGenerativeAIAbortError,
  GoogleGenerativeAIFetchError,
  GoogleGenerativeAIRequestInputError,
} from "@google/generative-ai";
import { describe, expect, it, vi } from "vitest";
import {
  GeminiAdapter,
  type GeminiClientLike,
} from "../src/services/providers/adapters/gemini.adapter.js";
import {
  ProviderAuthenticationError,
  ProviderBadRequestError,
  ProviderQuotaExceededError,
  ProviderRateLimitError,
  ProviderServiceError,
  ProviderTimeoutError,
} from "../src/utils/errors.js";

const baseConfig = {
  apiKey: "AIza-test-secret-gemini-key",
  defaultModel: "gemini-3-flash-preview",
  timeoutMs: 15000,
};

function createMockGeminiClient(
  impl: (...args: unknown[]) => Promise<unknown>
): { client: GeminiClientLike; generateContent: ReturnType<typeof vi.fn>; getGenerativeModel: ReturnType<typeof vi.fn> } {
  const generateContent = vi.fn(impl);
  const getGenerativeModel = vi.fn(() => ({ generateContent }));
  return {
    client: { getGenerativeModel } as unknown as GeminiClientLike,
    generateContent,
    getGenerativeModel,
  };
}

describe("GeminiAdapter", () => {
  it("normalizes Gemini responses, system instructions, token usage, and forwards AbortSignal", async () => {
    const controller = new AbortController();
    const { client, generateContent, getGenerativeModel } =
      createMockGeminiClient(async () => ({
        response: {
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ text: "Gemini response." }],
              },
            },
          ],
          usageMetadata: {
            promptTokenCount: 12,
            candidatesTokenCount: 18,
            totalTokenCount: 30,
          },
        },
      }));

    const adapter = new GeminiAdapter(baseConfig, client);
    const result = await adapter.generateCompletion({
      model: "default",
      messages: [
        { role: "system", content: "You are helpful." },
        { role: "user", content: "Hello" },
        { role: "assistant", content: "Hi!" },
        { role: "user", content: "Explain CAP theorem." },
      ],
      temperature: 0.5,
      maxTokens: 300,
      signal: controller.signal,
    });

    expect(getGenerativeModel).toHaveBeenCalledWith({
      model: "gemini-3-flash-preview",
      systemInstruction: "You are helpful.",
    });
    expect(generateContent).toHaveBeenCalledWith(
      {
        contents: [
          { role: "user", parts: [{ text: "Hello" }] },
          { role: "model", parts: [{ text: "Hi!" }] },
          { role: "user", parts: [{ text: "Explain CAP theorem." }] },
        ],
        generationConfig: {
          temperature: 0.5,
          maxOutputTokens: 300,
        },
      },
      { timeout: 15000, signal: controller.signal }
    );
    expect(result.provider).toBe("gemini");
    expect(result.model).toBe("gemini-3-flash-preview");
    expect(result.content).toBe("Gemini response.");
    expect(result.usage).toEqual({
      promptTokens: 12,
      completionTokens: 18,
      totalTokens: 30,
    });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("maps authentication, rate limit, bad request, timeout, and 5xx errors", async () => {
    const authClient = createMockGeminiClient(async () => {
      throw new GoogleGenerativeAIFetchError("Unauthorized", 401);
    }).client;
    await expect(
      new GeminiAdapter(baseConfig, authClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderAuthenticationError);

    const rateClient = createMockGeminiClient(async () => {
      throw new GoogleGenerativeAIFetchError("Rate limit exceeded", 429);
    }).client;
    await expect(
      new GeminiAdapter(baseConfig, rateClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderRateLimitError);

    const quotaClient = createMockGeminiClient(async () => {
      throw new GoogleGenerativeAIFetchError("Quota exceeded", 429);
    }).client;
    await expect(
      new GeminiAdapter(baseConfig, quotaClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderQuotaExceededError);

    const badInputClient = createMockGeminiClient(async () => {
      throw new GoogleGenerativeAIRequestInputError("Invalid input");
    }).client;
    await expect(
      new GeminiAdapter(baseConfig, badInputClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderBadRequestError);

    const abortClient = createMockGeminiClient(async () => {
      throw new GoogleGenerativeAIAbortError("Aborted");
    }).client;
    await expect(
      new GeminiAdapter(baseConfig, abortClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderTimeoutError);

    const serverClient = createMockGeminiClient(async () => {
      throw new GoogleGenerativeAIFetchError("Internal", 500);
    }).client;
    await expect(
      new GeminiAdapter(baseConfig, serverClient).generateCompletion({
        messages: [{ role: "user", content: "Hi" }],
      })
    ).rejects.toThrow(ProviderServiceError);
  });
});
