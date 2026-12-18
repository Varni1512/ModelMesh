import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { NoopExecutionLogger } from "../src/modules/execution/execution.logger.js";
import { ChatService } from "../src/services/chat.service.js";
import type { LLMProvider } from "../src/services/providers/interfaces/llm-provider.interface.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import { InMemoryProviderHealthTracker } from "../src/services/routing/provider-health.js";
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
  let registry: ProviderRegistry;

  beforeAll(async () => {
    registry = new ProviderRegistry();
    const mockGroqProvider: LLMProvider = {
      providerId: "groq",
      getDefaultModel: () => "llama-3.3-70b-versatile",
      generateCompletion: mockGenerateCompletion,
    };

    registry.register(mockGroqProvider);
    const healthTracker = new InMemoryProviderHealthTracker({
      consecutiveFailureThreshold: 100,
    });
    const chatService = new ChatService(registry, {
      healthTracker,
      executionConfig: { retry: { maxAttemptsPerProvider: 1 } },
      logger: new NoopExecutionLogger(),
    });
    const app = createApp({ chatService, enableApiKeyAuth: false });

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  beforeEach(() => {
    mockGenerateCompletion.mockReset();
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("preserves GET /api/v1/health and reports separate service statuses", async () => {
    const res = await fetch(`${baseUrl}/api/v1/health`);
    const body = (await res.json()) as {
      success: boolean;
      message: string;
      services: {
        api: { status: string };
        postgres: { status: string };
        redis: { status: string };
      };
    };

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.message).toBe("ModelMesh API is running");
    expect(body.services.api.status).toBe("healthy");
    expect(body.services.postgres).toBeDefined();
    expect(body.services.redis).toBeDefined();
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
        routing: expect.objectContaining({
          provider: "groq",
          model: "llama-3.3-70b-versatile",
          strategy: "explicit",
          fallbackUsed: false,
          attemptCount: 1,
          retryCount: 0,
          attemptedProviders: ["groq"],
          estimatedCost: {
            amount: expect.any(Number),
            currency: "USD",
          },
          selectionReason: "Explicit provider and model selection",
        }),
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

  it("supports automatic routing via POST /api/v1/chat/completions", async () => {
    mockGenerateCompletion.mockResolvedValueOnce({
      provider: "groq",
      model: "openai/gpt-oss-20b",
      content: "Cost-optimized response.",
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      latencyMs: 140,
    });

    const res = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "auto",
        model: "auto",
        routingStrategy: "cost_optimized",
        messages: [{ role: "user", content: "Explain distributed systems." }],
        maxTokens: 200,
      }),
    });

    const body = (await res.json()) as {
      success: boolean;
      data: {
        routing: {
          provider: string;
          model: string;
          strategy: string;
          estimatedCost: { amount: number; currency: string };
          selectionReason: string;
        };
      };
    };

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.routing.provider).toBe("groq");
    expect(body.data.routing.model).toBe("openai/gpt-oss-20b");
    expect(body.data.routing.strategy).toBe("cost_optimized");
    expect(body.data.routing.estimatedCost.currency).toBe("USD");
  });

  it("returns 400 VALIDATION_ERROR for invalid routing configuration", async () => {
    const res = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "auto",
        routingStrategy: "invalid_strategy",
        routing: {
          maxEstimatedCost: -1,
          weights: { cost: 0, latency: 0, availability: 0 },
        },
        messages: [{ role: "user", content: "Hello" }],
      }),
    });

    const body = (await res.json()) as {
      success: boolean;
      error: { code: string };
    };

    expect(res.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });
});
