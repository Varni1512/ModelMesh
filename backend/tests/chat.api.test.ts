import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { ChatService } from "../src/services/chat.service.js";
import type { LLMProvider } from "../src/services/providers/interfaces/llm-provider.interface.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import {
  ProviderAuthenticationError,
  ProviderConfigurationError,
  ProviderRateLimitError,
  ProviderServiceError,
  ProviderTimeoutError,
} from "../src/utils/errors.js";

describe("Chat API & Health Endpoints", () => {
  let server: Server;
  let baseUrl: string;
  const mockGenerateCompletion = vi.fn();

  beforeAll(async () => {
    const registry = new ProviderRegistry();
    const mockGroqProvider: LLMProvider = {
      providerId: "groq",
      getDefaultModel: () => "llama-3.3-70b-versatile",
      generateCompletion: mockGenerateCompletion,
    };

    registry.register(mockGroqProvider);
    const chatService = new ChatService(registry);
    const app = createApp({ chatService });

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("preserves GET /api/v1/health", async () => {
    const res = await fetch(`${baseUrl}/api/v1/health`);
    const body = (await res.json()) as { success: boolean; message: string };

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.message).toBe("ModelMesh API is running");
  });

  it("returns standardized completion response for valid POST /api/v1/chat/completions", async () => {
    mockGenerateCompletion.mockResolvedValueOnce({
      provider: "groq",
      model: "llama-3.3-70b-versatile",
      content: "Distributed systems are networks of independent computers.",
      usage: {
        promptTokens: 25,
        completionTokens: 120,
        totalTokens: 145,
      },
      latencyMs: 310,
    });

    const res = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "groq",
        model: "default",
        messages: [
          { role: "system", content: "You are a helpful assistant." },
          { role: "user", content: "Explain distributed systems." },
        ],
        temperature: 0.7,
        maxTokens: 500,
      }),
    });

    const body = (await res.json()) as {
      success: boolean;
      data: {
        provider: string;
        model: string;
        content: string;
        usage: {
          promptTokens: number;
          completionTokens: number;
          totalTokens: number;
        };
        latencyMs: number;
      };
    };

    expect(res.status).toBe(200);
    expect(body).toEqual({
      success: true,
      data: {
        provider: "groq",
        model: "llama-3.3-70b-versatile",
        content: "Distributed systems are networks of independent computers.",
        usage: {
          promptTokens: 25,
          completionTokens: 120,
          totalTokens: 145,
        },
        latencyMs: 310,
      },
    });
  });

  it("returns 400 VALIDATION_ERROR for invalid request payloads", async () => {
    const res = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "groq",
        messages: [{ role: "invalid_role", content: "" }],
        temperature: 3.5,
      }),
    });

    const body = (await res.json()) as {
      success: boolean;
      error: { code: string; message: string; details?: unknown[] };
    };

    expect(res.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(Array.isArray(body.error.details)).toBe(true);
  });

  it("returns 400 INVALID_JSON for malformed JSON bodies", async () => {
    const res = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{invalid-json",
    });

    const body = (await res.json()) as {
      success: boolean;
      error: { code: string };
    };

    expect(res.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("INVALID_JSON");
  });

  it("returns 400 UNSUPPORTED_PROVIDER for unsupported providers", async () => {
    const res = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "openai",
        messages: [{ role: "user", content: "Hello" }],
      }),
    });

    const body = (await res.json()) as {
      success: boolean;
      error: { code: string };
    };

    expect(res.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("UNSUPPORTED_PROVIDER");
  });

  it.each([
    [
      "missing configuration",
      new ProviderConfigurationError("Groq provider is not configured."),
      500,
      "PROVIDER_CONFIGURATION_ERROR",
    ],
    [
      "auth failure",
      new ProviderAuthenticationError("groq"),
      502,
      "PROVIDER_AUTH_ERROR",
    ],
    [
      "rate limit",
      new ProviderRateLimitError("groq"),
      429,
      "PROVIDER_RATE_LIMIT",
    ],
    ["timeout", new ProviderTimeoutError("groq"), 504, "PROVIDER_TIMEOUT"],
    [
      "upstream service error",
      new ProviderServiceError("groq"),
      502,
      "PROVIDER_SERVICE_ERROR",
    ],
  ])(
    "maps %s to consistent error response",
    async (_label, error, expectedStatus, expectedCode) => {
      mockGenerateCompletion.mockRejectedValueOnce(error);

      const res = await fetch(`${baseUrl}/api/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "groq",
          messages: [{ role: "user", content: "Hello" }],
        }),
      });

      const body = (await res.json()) as {
        success: boolean;
        error: { code: string; message: string };
      };

      expect(res.status).toBe(expectedStatus);
      expect(body.success).toBe(false);
      expect(body.error.code).toBe(expectedCode);
      expect(body).not.toHaveProperty("stack");
    }
  );
});
