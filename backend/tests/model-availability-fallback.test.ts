import { describe, expect, it, vi } from "vitest";
import { classifyError } from "../src/modules/execution/error.classifier.js";
import { ChatService } from "../src/services/chat.service.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import { InMemoryLatencyTracker } from "../src/services/routing/latency-tracker.js";
import { InMemoryModelAvailabilityTracker } from "../src/services/routing/model-availability.js";
import type { LLMProvider, ProviderId } from "../src/types/llm.types.js";
import {
  ProviderAuthenticationError,
  ProviderBadRequestError,
  ProviderModelUnavailableError,
} from "../src/utils/errors.js";

function createMockProvider(
  providerId: ProviderId,
  defaultModel: string,
  impl?: LLMProvider["generateCompletion"]
): LLMProvider {
  return {
    providerId,
    displayName: providerId.toUpperCase(),
    defaultModel,
    generateCompletion:
      impl ??
      vi.fn(async (req) => ({
        provider: providerId,
        model: req.model ?? defaultModel,
        content: `ok-from-${providerId}`,
        usage: { promptTokens: 8, completionTokens: 12, totalTokens: 20 },
        latencyMs: 40,
      })),
  };
}

function createRegistry(
  providers: Array<{
    id: ProviderId;
    model: string;
    impl?: LLMProvider["generateCompletion"];
  }>
) {
  const registry = new ProviderRegistry();
  for (const p of providers) {
    registry.register(createMockProvider(p.id, p.model, p.impl));
  }
  return registry;
}

describe("Automatic Routing, Model Availability & Fallback Classification", () => {
  it("1. Groq succeeds: returns Groq response", async () => {
    const latencyTracker = new InMemoryLatencyTracker();
    latencyTracker.recordLatency("groq", "openai/gpt-oss-20b", 20);
    latencyTracker.recordLatency("gemini", "gemini-3-flash-preview", 200);

    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b" },
      { id: "gemini", model: "gemini-3-flash-preview" },
    ]);
    const chatService = new ChatService(registry, { latencyTracker });

    const res = await chatService.createCompletion({
      tenantId: "t-1",
      accountMode: "MANAGED",
      defaultRoutingStrategy: "latency_optimized",
      allowedModels: {
        groq: ["openai/gpt-oss-20b"],
        gemini: ["gemini-3-flash-preview"],
      },
      messages: [{ role: "user", content: "Hello" }],
    });

    expect(res.provider).toBe("groq");
    expect(res.model).toBe("openai/gpt-oss-20b");
    expect(res.routing?.fallbackUsed).toBe(false);
  });

  it("2. Gemini succeeds: returns Gemini response", async () => {
    const latencyTracker = new InMemoryLatencyTracker();
    latencyTracker.recordLatency("gemini", "gemini-3-flash-preview", 20);
    latencyTracker.recordLatency("groq", "openai/gpt-oss-20b", 200);

    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b" },
      { id: "gemini", model: "gemini-3-flash-preview" },
    ]);
    const chatService = new ChatService(registry, { latencyTracker });

    const res = await chatService.createCompletion({
      tenantId: "t-1",
      accountMode: "MANAGED",
      defaultRoutingStrategy: "latency_optimized",
      allowedModels: {
        groq: ["openai/gpt-oss-20b"],
        gemini: ["gemini-3-flash-preview"],
      },
      messages: [{ role: "user", content: "Hello" }],
    });

    expect(res.provider).toBe("gemini");
    expect(res.model).toBe("gemini-3-flash-preview");
    expect(res.routing?.fallbackUsed).toBe(false);
  });

  it("3. Groq model unavailable: automatically falls back to Gemini without retrying Groq", async () => {
    const latencyTracker = new InMemoryLatencyTracker();
    latencyTracker.recordLatency("groq", "openai/gpt-oss-20b", 15);
    latencyTracker.recordLatency("gemini", "gemini-3-flash-preview", 200);

    const groqFn = vi.fn(async () => {
      throw new ProviderModelUnavailableError(
        "groq",
        "openai/gpt-oss-20b",
        "Requested model was not found or is not accessible on Groq."
      );
    });
    const geminiFn = vi.fn(async (req) => ({
      provider: "gemini" as const,
      model: req.model ?? "gemini-3-flash-preview",
      content: "gemini-fallback-reply",
      usage: { promptTokens: 5, completionTokens: 7, totalTokens: 12 },
      latencyMs: 55,
    }));

    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b", impl: groqFn },
      { id: "gemini", model: "gemini-3-flash-preview", impl: geminiFn },
    ]);
    const modelAvailabilityTracker = new InMemoryModelAvailabilityTracker();
    const chatService = new ChatService(registry, {
      latencyTracker,
      modelAvailabilityTracker,
      executionConfig: { maxAttemptsPerProvider: 3, maxFallbackProviders: 2 },
    });

    const res = await chatService.createCompletion({
      tenantId: "t-1",
      accountMode: "MANAGED",
      defaultRoutingStrategy: "latency_optimized",
      allowedModels: {
        groq: ["openai/gpt-oss-20b"],
        gemini: ["gemini-3-flash-preview"],
      },
      messages: [{ role: "user", content: "Which model are you?" }],
    });

    expect(res.provider).toBe("gemini");
    expect(res.model).toBe("gemini-3-flash-preview");
    expect(res.routing?.fallbackUsed).toBe(true);
    // Do NOT retry unavailable model repeatedly
    expect(groqFn).toHaveBeenCalledTimes(1);
    expect(geminiFn).toHaveBeenCalledTimes(1);
    // Marked unavailable for subsequent routing
    expect(
      modelAvailabilityTracker.isModelAvailable("groq", "openai/gpt-oss-20b")
    ).toBe(false);
  });

  it("4. Gemini model unavailable: automatically falls back to Groq without retrying Gemini", async () => {
    const latencyTracker = new InMemoryLatencyTracker();
    latencyTracker.recordLatency("gemini", "gemini-3-flash-preview", 15);
    latencyTracker.recordLatency("groq", "openai/gpt-oss-20b", 200);

    const geminiFn = vi.fn(async () => {
      throw new ProviderModelUnavailableError("gemini", "gemini-3-flash-preview");
    });
    const groqFn = vi.fn(async (req) => ({
      provider: "groq" as const,
      model: req.model ?? "openai/gpt-oss-20b",
      content: "groq-fallback-reply",
      usage: { promptTokens: 5, completionTokens: 7, totalTokens: 12 },
      latencyMs: 35,
    }));

    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b", impl: groqFn },
      { id: "gemini", model: "gemini-3-flash-preview", impl: geminiFn },
    ]);
    const chatService = new ChatService(registry, {
      latencyTracker,
      executionConfig: { maxAttemptsPerProvider: 3, maxFallbackProviders: 2 },
    });

    const res = await chatService.createCompletion({
      tenantId: "t-1",
      accountMode: "MANAGED",
      defaultRoutingStrategy: "latency_optimized",
      allowedModels: {
        groq: ["openai/gpt-oss-20b"],
        gemini: ["gemini-3-flash-preview"],
      },
      messages: [{ role: "user", content: "Fallback to Groq" }],
    });

    expect(res.provider).toBe("groq");
    expect(res.routing?.fallbackUsed).toBe(true);
    expect(geminiFn).toHaveBeenCalledTimes(1);
    expect(groqFn).toHaveBeenCalledTimes(1);
  });

  it("5. both providers unavailable: returns sanitized ProviderModelUnavailableError with execution details", async () => {
    const groqFn = vi.fn(async () => {
      throw new ProviderModelUnavailableError("groq", "openai/gpt-oss-20b");
    });
    const geminiFn = vi.fn(async () => {
      throw new ProviderModelUnavailableError("gemini", "gemini-3-flash-preview");
    });

    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b", impl: groqFn },
      { id: "gemini", model: "gemini-3-flash-preview", impl: geminiFn },
    ]);
    const chatService = new ChatService(registry, {
      executionConfig: { maxAttemptsPerProvider: 2, maxFallbackProviders: 2 },
    });

    let caught: unknown;
    try {
      await chatService.createCompletion({
        tenantId: "t-1",
        requestId: "req-both-fail",
        accountMode: "MANAGED",
        allowedModels: {
          groq: ["openai/gpt-oss-20b"],
          gemini: ["gemini-3-flash-preview"],
        },
        messages: [{ role: "user", content: "Both fail" }],
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ProviderModelUnavailableError);
    const err = caught as ProviderModelUnavailableError;
    expect(err.details?.[0]?.message).toContain("fallbackAttempted=true");
    expect(err.details?.[0]?.message).toContain("category=model_unavailable");
    expect(err.details?.[0]?.message).toContain("requestId=req-both-fail");
  });

  it("6. invalid Groq credentials: does not retry authentication failure and does not fall back", async () => {
    const latencyTracker = new InMemoryLatencyTracker();
    latencyTracker.recordLatency("groq", "openai/gpt-oss-20b", 10);
    latencyTracker.recordLatency("gemini", "gemini-3-flash-preview", 200);

    const groqAuthFail = vi.fn(async () => {
      throw new ProviderAuthenticationError("groq");
    });
    const geminiFn = vi.fn();

    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b", impl: groqAuthFail },
      { id: "gemini", model: "gemini-3-flash-preview", impl: geminiFn },
    ]);
    const chatService = new ChatService(registry, {
      latencyTracker,
      executionConfig: { maxAttemptsPerProvider: 3, maxFallbackProviders: 2 },
    });

    await expect(
      chatService.createCompletion({
        tenantId: "t-1",
        accountMode: "MANAGED",
        defaultRoutingStrategy: "latency_optimized",
        allowedModels: {
          groq: ["openai/gpt-oss-20b"],
          gemini: ["gemini-3-flash-preview"],
        },
        messages: [{ role: "user", content: "Auth fail" }],
      })
    ).rejects.toBeInstanceOf(ProviderAuthenticationError);

    expect(groqAuthFail).toHaveBeenCalledTimes(1);
    expect(geminiFn).not.toHaveBeenCalled();
  });

  it("7. unauthorized provider is never used during fallback", async () => {
    const groqFail = vi.fn(async () => {
      throw new ProviderModelUnavailableError("groq", "openai/gpt-oss-20b");
    });
    const openaiFn = vi.fn();
    const geminiFn = vi.fn();

    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b", impl: groqFail },
      { id: "gemini", model: "gemini-3-flash-preview", impl: geminiFn },
      { id: "openai", model: "gpt-4o-mini", impl: openaiFn },
    ]);
    const chatService = new ChatService(registry, {
      executionConfig: { maxAttemptsPerProvider: 1, maxFallbackProviders: 3 },
    });

    await expect(
      chatService.createCompletion({
        tenantId: "t-1",
        // Only Groq is allowed; Gemini and OpenAI are NOT allowed
        allowedModels: { groq: ["openai/gpt-oss-20b"] },
        messages: [{ role: "user", content: "No unauthorized fallback" }],
      })
    ).rejects.toBeInstanceOf(ProviderModelUnavailableError);

    expect(openaiFn).not.toHaveBeenCalled();
    expect(geminiFn).not.toHaveBeenCalled();
  });

  it("8. classifies ProviderModelUnavailableError and HTTP 404 as non-retryable, fallback-eligible", () => {
    const modelErr = classifyError(
      new ProviderModelUnavailableError("groq", "missing-model"),
      "groq"
    );
    expect(modelErr.retryable).toBe(false);
    expect(modelErr.fallbackEligible).toBe(true);
    expect(modelErr.countsTowardCircuitBreaker).toBe(false);
    expect(modelErr.category).toBe("model_unavailable");

    const http404 = classifyError({ status: 404, message: "Not found" }, "groq");
    expect(http404.retryable).toBe(false);
    expect(http404.fallbackEligible).toBe(true);
    expect(http404.category).toBe("model_unavailable");
    expect(http404.appError).toBeInstanceOf(ProviderModelUnavailableError);
  });

  it("9. generic invalid request errors (ProviderBadRequestError) do not trigger fallback", async () => {
    const classified = classifyError(
      new ProviderBadRequestError("groq", "Malformed message"),
      "groq"
    );
    expect(classified.retryable).toBe(false);
    expect(classified.fallbackEligible).toBe(false);
    expect(classified.category).toBe("invalid_request");

    const latencyTracker = new InMemoryLatencyTracker();
    latencyTracker.recordLatency("groq", "openai/gpt-oss-20b", 10);
    latencyTracker.recordLatency("gemini", "gemini-3-flash-preview", 200);

    const groqBadReq = vi.fn(async () => {
      throw new ProviderBadRequestError("groq", "Malformed message");
    });
    const geminiFn = vi.fn();

    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b", impl: groqBadReq },
      { id: "gemini", model: "gemini-3-flash-preview", impl: geminiFn },
    ]);
    const chatService = new ChatService(registry, { latencyTracker });

    await expect(
      chatService.createCompletion({
        tenantId: "t-1",
        accountMode: "MANAGED",
        defaultRoutingStrategy: "latency_optimized",
        allowedModels: {
          groq: ["openai/gpt-oss-20b"],
          gemini: ["gemini-3-flash-preview"],
        },
        messages: [{ role: "user", content: "Bad request" }],
      })
    ).rejects.toBeInstanceOf(ProviderBadRequestError);

    expect(groqBadReq).toHaveBeenCalledTimes(1);
    expect(geminiFn).not.toHaveBeenCalled();
  });
});
