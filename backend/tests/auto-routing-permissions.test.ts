import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { ChatController } from "../src/controllers/chat.controller.js";
import type { ProviderConfigService } from "../src/modules/provider-config/provider-config.service.js";
import { ChatService } from "../src/services/chat.service.js";
import { ProviderFactory } from "../src/services/providers/provider-factory.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import { InMemoryLatencyTracker } from "../src/services/routing/latency-tracker.js";
import { InMemoryProviderHealthTracker } from "../src/services/routing/provider-health.js";
import type { LLMProvider, ProviderId } from "../src/types/llm.types.js";
import { ForbiddenError, ProviderTimeoutError } from "../src/utils/errors.js";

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
        content: `reply-from-${providerId}-${req.model ?? defaultModel}`,
        usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
        latencyMs: 50,
      })),
  };
}

function createRegistry(providers: Array<{ id: ProviderId; model: string; impl?: LLMProvider["generateCompletion"] }>) {
  const registry = new ProviderRegistry();
  for (const p of providers) {
    registry.register(createMockProvider(p.id, p.model, p.impl));
  }
  return registry;
}

function createMockReqRes(body: unknown, auth?: Record<string, unknown>) {
  const req = {
    body,
    header: () => undefined,
  } as unknown as Request;

  let statusCode = 200;
  let jsonBody: unknown;
  const res = {
    locals: {
      ...(auth ? { auth } : {}),
      requestId: "req-test-1",
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      jsonBody = payload;
      return this;
    },
  } as unknown as Response;

  return {
    req,
    res,
    getStatus: () => statusCode,
    getJson: () => jsonBody as { success: boolean; data: any },
  };
}

describe("Automatic Model Selection & Intelligent Routing", () => {
  it("1. accepts model-less request ({ messages }) via ChatController and auto-selects an eligible model", async () => {
    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b" },
      { id: "gemini", model: "gemini-3-flash-preview" },
    ]);
    const chatService = new ChatService(registry);
    const controller = new ChatController(chatService);

    const { req, res, getStatus, getJson } = createMockReqRes(
      {
        messages: [{ role: "user", content: "Explain machine learning simply." }],
      },
      {
        authenticationType: "api_key",
        tenantId: "t-1",
        apiKeyId: "k-1",
        keyPrefix: "mm_dev_1234",
        tenantStatus: "ACTIVE",
        accountMode: "MANAGED",
        allowedModels: { groq: ["openai/gpt-oss-20b"] },
        defaultRoutingStrategy: "balanced",
      }
    );

    await controller.createCompletion(req, res);

    expect(getStatus()).toBe(200);
    const payload = getJson();
    expect(payload.success).toBe(true);
    expect(payload.data.provider).toBe("groq");
    expect(payload.data.model).toBe("openai/gpt-oss-20b");
    expect(payload.data.routing.strategy).toBe("balanced");
    expect(payload.data.routing.executionMode).toBe("MANAGED");
  });

  it("2. Groq-only API key automatically routes only to Groq models", async () => {
    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b" },
      { id: "gemini", model: "gemini-3-flash-preview" },
    ]);
    const chatService = new ChatService(registry);

    const res = await chatService.createCompletion({
      tenantId: "t-1",
      accountMode: "MANAGED",
      allowedModels: { groq: ["openai/gpt-oss-20b"] },
      messages: [{ role: "user", content: "Hello" }],
    });

    expect(res.provider).toBe("groq");
    expect(res.model).toBe("openai/gpt-oss-20b");
  });

  it("3. Gemini-only API key automatically routes only to Gemini models", async () => {
    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b" },
      { id: "gemini", model: "gemini-3-flash-preview" },
    ]);
    const chatService = new ChatService(registry);

    const res = await chatService.createCompletion({
      tenantId: "t-1",
      accountMode: "MANAGED",
      allowedModels: { gemini: ["gemini-3-flash-preview"] },
      messages: [{ role: "user", content: "Hello" }],
    });

    expect(res.provider).toBe("gemini");
    expect(res.model).toBe("gemini-3-flash-preview");
  });

  it("4. Groq + Gemini API key routes across permitted operational models", async () => {
    const latencyTracker = new InMemoryLatencyTracker();
    latencyTracker.recordLatency("gemini", "gemini-3-flash-preview", 40);
    latencyTracker.recordLatency("groq", "openai/gpt-oss-20b", 350);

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
      messages: [{ role: "user", content: "Pick fastest" }],
    });

    expect(res.provider).toBe("gemini");
    expect(res.model).toBe("gemini-3-flash-preview");
    expect(res.routing?.strategy).toBe("latency_optimized");
  });

  it("5. excludes unconfigured providers from automatic selection", async () => {
    // Only Gemini is registered; Groq is NOT configured in registry
    const registry = createRegistry([{ id: "gemini", model: "gemini-3-flash-preview" }]);
    const chatService = new ChatService(registry);

    const res = await chatService.createCompletion({
      tenantId: "t-1",
      allowedModels: {
        groq: ["openai/gpt-oss-20b"],
        gemini: ["gemini-3-flash-preview"],
      },
      messages: [{ role: "user", content: "Route around unconfigured" }],
    });

    expect(res.provider).toBe("gemini");
    expect(res.model).toBe("gemini-3-flash-preview");
  });

  it("6. excludes unhealthy providers (in health cooldown) from automatic selection", async () => {
    const healthTracker = new InMemoryProviderHealthTracker({
      failureThreshold: 1,
      cooldownMs: 60_000,
    });
    healthTracker.recordFailure("groq", "timeout");

    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b" },
      { id: "gemini", model: "gemini-3-flash-preview" },
    ]);
    const chatService = new ChatService(registry, { healthTracker });

    const res = await chatService.createCompletion({
      tenantId: "t-1",
      accountMode: "MANAGED",
      allowedModels: {
        groq: ["openai/gpt-oss-20b"],
        gemini: ["gemini-3-flash-preview"],
      },
      messages: [{ role: "user", content: "Skip unhealthy groq" }],
    });

    expect(res.provider).toBe("gemini");
  });

  it("7. excludes unauthorized models/providers from automatic selection", async () => {
    const latencyTracker = new InMemoryLatencyTracker();
    // Groq is much cheaper/faster, but NOT in allowedModels
    latencyTracker.recordLatency("groq", "openai/gpt-oss-20b", 10);
    latencyTracker.recordLatency("gemini", "gemini-3-flash-preview", 200);

    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b" },
      { id: "gemini", model: "gemini-3-flash-preview" },
    ]);
    const chatService = new ChatService(registry, { latencyTracker });

    const res = await chatService.createCompletion({
      tenantId: "t-1",
      accountMode: "MANAGED",
      defaultRoutingStrategy: "cost_optimized",
      allowedModels: { gemini: ["gemini-3-flash-preview"] },
      messages: [{ role: "user", content: "Only gemini allowed" }],
    });

    expect(res.provider).toBe("gemini");
  });

  it("8. explicit allowed model request succeeds and executes the exact requested model", async () => {
    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b" },
      { id: "gemini", model: "gemini-3-flash-preview" },
    ]);
    const chatService = new ChatService(registry);

    const res = await chatService.createCompletion({
      tenantId: "t-1",
      accountMode: "MANAGED",
      provider: "groq",
      model: "openai/gpt-oss-120b",
      allowedModels: {
        groq: ["openai/gpt-oss-20b", "openai/gpt-oss-120b"],
        gemini: ["gemini-3-flash-preview"],
      },
      messages: [{ role: "user", content: "Use 120b" }],
    });

    expect(res.provider).toBe("groq");
    expect(res.model).toBe("openai/gpt-oss-120b");
    expect(res.routing?.strategy).toBe("explicit");
  });

  it("9. explicit unauthorized model or provider returns 403 ForbiddenError without fallback", async () => {
    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b" },
      { id: "gemini", model: "gemini-3-flash-preview" },
    ]);
    const chatService = new ChatService(registry);

    await expect(
      chatService.createCompletion({
        tenantId: "t-1",
        accountMode: "MANAGED",
        provider: "gemini",
        model: "gemini-3-flash-preview",
        allowedModels: { groq: ["openai/gpt-oss-20b"] },
        messages: [{ role: "user", content: "Unauthorized provider" }],
      })
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      chatService.createCompletion({
        tenantId: "t-1",
        accountMode: "MANAGED",
        provider: "groq",
        model: "openai/gpt-oss-120b",
        allowedModels: { groq: ["openai/gpt-oss-20b"] },
        messages: [{ role: "user", content: "Unauthorized model" }],
      })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("10. automatic fallback only tries permitted operational models and never an unauthorized model", async () => {
    const latencyTracker = new InMemoryLatencyTracker();
    latencyTracker.recordLatency("groq", "openai/gpt-oss-20b", 15);
    latencyTracker.recordLatency("gemini", "gemini-3-flash-preview", 200);

    const groqFail = vi.fn(async () => {
      throw new ProviderTimeoutError("groq", 1000);
    });
    const geminiOk = vi.fn(async (req) => ({
      provider: "gemini" as const,
      model: req.model ?? "gemini-3-flash-preview",
      content: "fallback-ok",
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      latencyMs: 60,
    }));

    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b", impl: groqFail },
      { id: "gemini", model: "gemini-3-flash-preview", impl: geminiOk },
    ]);
    const chatService = new ChatService(registry, {
      latencyTracker,
      executionConfig: {
        maxAttemptsPerProvider: 1,
        maxFallbackProviders: 2,
      },
    });

    const res = await chatService.createCompletion({
      tenantId: "t-1",
      accountMode: "MANAGED",
      defaultRoutingStrategy: "latency_optimized",
      allowedModels: {
        groq: ["openai/gpt-oss-20b"],
        gemini: ["gemini-3-flash-preview"],
      },
      messages: [{ role: "user", content: "Fallback test" }],
    });

    expect(res.provider).toBe("gemini");
    expect(res.routing?.fallbackUsed).toBe(true);
    expect(geminiOk).toHaveBeenCalledTimes(1);
  });

  it("11. Managed mode uses admin registry credentials and excludes OpenAI/Anthropic", async () => {
    const registry = createRegistry([
      { id: "openai", model: "gpt-4o-mini" },
      { id: "anthropic", model: "claude-3-5-haiku-latest" },
      { id: "groq", model: "openai/gpt-oss-20b" },
    ]);
    const chatService = new ChatService(registry);

    const res = await chatService.createCompletion({
      tenantId: "t-managed",
      accountMode: "MANAGED",
      allowedModels: {
        openai: ["gpt-4o-mini"],
        groq: ["openai/gpt-oss-20b"],
      },
      messages: [{ role: "user", content: "Managed test" }],
    });

    expect(res.provider).toBe("groq");
    expect(res.routing?.executionMode).toBe("MANAGED");
  });

  it("12. BYOK mode resolves and executes with tenant's decrypted credentials", async () => {
    const registry = createRegistry([{ id: "openai", model: "gpt-4o-mini" }]);

    const mockProviderConfigService = {
      getUsableProvidersForTenant: vi.fn(
        async () => new Map<ProviderId, "BYOK" | "MANAGED">([["openai", "BYOK"]])
      ),
      resolveExecutionCredential: vi.fn(async () => ({
        mode: "BYOK" as const,
        apiKey: "sk-tenant-secret-key",
        defaultModel: "gpt-4o-mini",
        fingerprint: "fp-tenant-1",
      })),
    } as unknown as ProviderConfigService;

    const byokAdapter = createMockProvider("openai", "gpt-4o-mini");
    const mockFactory = {
      createProviderWithCredentials: vi.fn(() => byokAdapter),
    } as unknown as ProviderFactory;

    const chatService = new ChatService(registry, {
      providerConfigService: mockProviderConfigService,
      providerFactory: mockFactory,
    });

    const res = await chatService.createCompletion({
      tenantId: "t-byok",
      accountMode: "BYOK",
      allowedModels: { openai: ["gpt-4o-mini"] },
      messages: [{ role: "user", content: "BYOK auto test" }],
    });

    expect(res.provider).toBe("openai");
    expect(res.model).toBe("gpt-4o-mini");
    expect(res.routing?.executionMode).toBe("BYOK");
    expect(mockFactory.createProviderWithCredentials).toHaveBeenCalledWith(
      "openai",
      expect.objectContaining({ apiKey: "sk-tenant-secret-key" })
    );
  });

  it("13. preserves backward compatibility for explicit provider: 'groq', model: 'default'", async () => {
    const registry = createRegistry([{ id: "groq", model: "openai/gpt-oss-20b" }]);
    const chatService = new ChatService(registry);
    const controller = new ChatController(chatService);

    const { req, res, getStatus, getJson } = createMockReqRes(
      {
        provider: "groq",
        model: "default",
        messages: [{ role: "user", content: "Legacy client payload" }],
      },
      {
        authenticationType: "api_key",
        tenantId: "t-1",
        apiKeyId: "k-1",
        keyPrefix: "mm_dev_1234",
        tenantStatus: "ACTIVE",
        accountMode: "MANAGED",
        allowedModels: { groq: ["openai/gpt-oss-20b"] },
        defaultRoutingStrategy: "balanced",
      }
    );

    await controller.createCompletion(req, res);

    expect(getStatus()).toBe(200);
    const payload = getJson();
    expect(payload.data.provider).toBe("groq");
    expect(payload.data.model).toBe("openai/gpt-oss-20b");
    expect(payload.data.routing.strategy).toBe("explicit");
  });

  it("14. respects API key defaultRoutingStrategy and forwards max_tokens + system prompt", async () => {
    const groqImpl = vi.fn(async (req) => ({
      provider: "groq" as const,
      model: req.model ?? "openai/gpt-oss-20b",
      content: "ok",
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      latencyMs: 30,
    }));
    const registry = createRegistry([
      { id: "groq", model: "openai/gpt-oss-20b", impl: groqImpl },
    ]);
    const chatService = new ChatService(registry);
    const controller = new ChatController(chatService);

    const { req, res, getStatus, getJson } = createMockReqRes(
      {
        system: "Be concise.",
        messages: [{ role: "user", content: "What is Redis?" }],
        max_tokens: 120,
      },
      {
        authenticationType: "api_key",
        tenantId: "t-1",
        apiKeyId: "k-1",
        keyPrefix: "mm_dev_1234",
        tenantStatus: "ACTIVE",
        accountMode: "MANAGED",
        allowedModels: { groq: ["openai/gpt-oss-20b"] },
        defaultRoutingStrategy: "cost_optimized",
      }
    );

    await controller.createCompletion(req, res);

    expect(getStatus()).toBe(200);
    expect(getJson().data.routing.strategy).toBe("cost_optimized");
    expect(groqImpl).toHaveBeenCalledWith(
      expect.objectContaining({
        maxTokens: 120,
        messages: [
          { role: "system", content: "Be concise." },
          { role: "user", content: "What is Redis?" },
        ],
      })
    );
  });
});
