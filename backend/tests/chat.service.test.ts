import { describe, expect, it, vi } from "vitest";
import { ChatService } from "../src/services/chat.service.js";
import type { LLMProvider } from "../src/services/providers/interfaces/llm-provider.interface.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import { UnsupportedProviderError } from "../src/utils/errors.js";

describe("ChatService", () => {
  it("delegates completion generation to the resolved provider", async () => {
    const registry = new ProviderRegistry();
    const generateCompletion = vi.fn(async () => ({
      provider: "groq" as const,
      model: "llama-3.3-70b-versatile",
      content: "Hello from mock provider",
      usage: {
        promptTokens: 10,
        completionTokens: 15,
        totalTokens: 25,
      },
      latencyMs: 42,
    }));

    const mockProvider: LLMProvider = {
      providerId: "groq",
      getDefaultModel: () => "llama-3.3-70b-versatile",
      generateCompletion,
    };

    registry.register(mockProvider);
    const chatService = new ChatService(registry);

    const response = await chatService.createCompletion({
      provider: "groq",
      model: "default",
      messages: [{ role: "user", content: "Hello" }],
      temperature: 0.5,
      maxTokens: 200,
    });

    expect(generateCompletion).toHaveBeenCalledWith({
      model: "default",
      messages: [{ role: "user", content: "Hello" }],
      temperature: 0.5,
      maxTokens: 200,
      timeoutMs: undefined,
    });
    expect(response.content).toBe("Hello from mock provider");
  });

  it("throws UnsupportedProviderError when provider is not registered", async () => {
    const registry = new ProviderRegistry();
    const chatService = new ChatService(registry);

    await expect(
      chatService.createCompletion({
        provider: "openai",
        messages: [{ role: "user", content: "Hello" }],
      })
    ).rejects.toThrow(UnsupportedProviderError);
  });
});
