import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { NoopExecutionLogger } from "../src/modules/execution/execution.logger.js";
import { ExecutionOrchestrator } from "../src/modules/execution/execution.orchestrator.js";
import { createExecutionConfig } from "../src/modules/execution/execution.config.js";
import { ProviderRateLimiter } from "../src/modules/rate-limit/provider-rate-limiter.js";
import { RateLimiter } from "../src/modules/rate-limit/rate-limiter.js";
import { RedisManager } from "../src/modules/redis/redis.manager.js";
import type { RedisClientLike } from "../src/modules/redis/redis.types.js";
import { ChatService } from "../src/services/chat.service.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import { InMemoryLatencyTracker } from "../src/services/routing/latency-tracker.js";
import { InMemoryProviderHealthTracker } from "../src/services/routing/provider-health.js";
import type { RoutingDecision } from "../src/services/routing/routing.types.js";
import { ProviderServiceError } from "../src/utils/errors.js";

function createInMemoryRedisMock(nowFn: () => number): RedisClientLike {
  const counters = new Map<string, { count: number; expiresAt: number }>();

  return {
    isOpen: true,
    isReady: true,
    on: () => {},
    connect: async () => {},
    quit: async () => {},
    ping: async () => "PONG",
    get: async () => null,
    set: async () => "OK",
    del: async () => 0,
    eval: async (_script, { keys, arguments: args }) => {
      const key = keys[0];
      const windowMs = Number(args[0]);
      const now = nowFn();
      const existing = counters.get(key);
      if (!existing || now >= existing.expiresAt) {
        const entry = { count: 1, expiresAt: now + windowMs };
        counters.set(key, entry);
        return [1, windowMs];
      }
      existing.count += 1;
      return [existing.count, Math.max(0, existing.expiresAt - now)];
    },
  };
}

function createConnectedRedisManager(client: RedisClientLike): RedisManager {
  const manager = new RedisManager({
    config: {
      url: "redis://localhost:6379",
      enabled: true,
      connectTimeoutMs: 1000,
    },
    clientFactory: () => client,
    logger: { log: () => {} },
  });
  return manager;
}

describe("RateLimiter & Distributed Enforcement", () => {
  it("enforces limits, tracks concurrent requests, and resets after window expiration", async () => {
    let fakeNow = 10_000;
    const mockClient = createInMemoryRedisMock(() => fakeNow);
    const manager = createConnectedRedisManager(mockClient);
    await manager.connect();

    const limiter = new RateLimiter({
      redisManager: manager,
      logger: { log: () => {} },
      nowFn: () => fakeNow,
    });

    const results = await Promise.all([
      limiter.consume("rl:client:a", 3, 10),
      limiter.consume("rl:client:a", 3, 10),
      limiter.consume("rl:client:a", 3, 10),
      limiter.consume("rl:client:a", 3, 10),
    ]);

    expect(results.filter((r) => r.allowed)).toHaveLength(3);
    expect(results.filter((r) => !r.allowed)).toHaveLength(1);
    expect(results[3].source).toBe("redis");

    // Advance past 10s window -> counter resets
    fakeNow += 11_000;
    const afterReset = await limiter.consume("rl:client:a", 3, 10);
    expect(afterReset.allowed).toBe(true);
    expect(afterReset.currentCount).toBe(1);
  });

  it("keeps client counters independent and falls back to memory when Redis is unavailable", async () => {
    let fakeNow = 1000;
    const degradedManager = new RedisManager({
      config: {
        url: "redis://localhost:6379",
        enabled: false,
        connectTimeoutMs: 1000,
      },
      logger: { log: () => {} },
    });

    const limiter = new RateLimiter({
      redisManager: degradedManager,
      logger: { log: () => {} },
      nowFn: () => fakeNow,
    });

    const a1 = await limiter.consume("rl:client:a", 1, 60);
    const a2 = await limiter.consume("rl:client:a", 1, 60);
    const b1 = await limiter.consume("rl:client:b", 1, 60);

    expect(a1.allowed).toBe(true);
    expect(a1.source).toBe("memory_fallback");
    expect(a2.allowed).toBe(false);
    expect(b1.allowed).toBe(true);
  });

  it("enforces independent per-provider limits and triggers fallback without counting retries", async () => {
    const fakeNow = 1000;
    const mockClient = createInMemoryRedisMock(() => fakeNow);
    const manager = createConnectedRedisManager(mockClient);
    await manager.connect();

    const limiter = new RateLimiter({
      redisManager: manager,
      logger: { log: () => {} },
      nowFn: () => fakeNow,
    });

    const providerRateLimiter = new ProviderRateLimiter({
      enabled: true,
      windowSeconds: 60,
      providerLimits: { groq: 1, openai: 5, gemini: 5, anthropic: 5 },
      rateLimiter: limiter,
      logger: { log: () => {} },
    });

    const registry = new ProviderRegistry();
    const groqFn = vi
      .fn()
      .mockRejectedValueOnce(new ProviderServiceError("groq"))
      .mockResolvedValueOnce({
        provider: "groq",
        model: "m1",
        content: "Groq retry succeeded",
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        latencyMs: 20,
      });
    const openaiFn = vi.fn().mockResolvedValue({
      provider: "openai",
      model: "gpt-4o-mini",
      content: "OpenAI fallback",
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      latencyMs: 30,
    });

    registry.register({
      providerId: "groq",
      getDefaultModel: () => "m1",
      generateCompletion: groqFn,
    });
    registry.register({
      providerId: "openai",
      getDefaultModel: () => "gpt-4o-mini",
      generateCompletion: openaiFn,
    });

    const orchestrator = new ExecutionOrchestrator({
      providerRegistry: registry,
      healthTracker: new InMemoryProviderHealthTracker(),
      latencyTracker: new InMemoryLatencyTracker(),
      providerRateLimiter,
      config: createExecutionConfig({
        retry: {
          maxAttemptsPerProvider: 2,
          maxFallbackProviders: 1,
          initialRetryDelayMs: 1,
          jitterEnabled: false,
        },
      }),
      logger: new NoopExecutionLogger(),
      sleepFn: async () => {},
    });

    const candidates: RoutingDecision[] = [
      {
        provider: "groq",
        model: "m1",
        strategy: "cost_optimized",
        estimatedCost: {
          amount: 0.0001,
          currency: "USD",
          isEstimate: true,
          estimatedInputTokens: 5,
          estimatedOutputTokens: 10,
        },
        selectionReason: "Primary",
        candidateCount: 2,
      },
      {
        provider: "openai",
        model: "gpt-4o-mini",
        strategy: "cost_optimized",
        estimatedCost: {
          amount: 0.0002,
          currency: "USD",
          isEstimate: true,
          estimatedInputTokens: 5,
          estimatedOutputTokens: 10,
        },
        selectionReason: "Fallback",
        candidateCount: 2,
      },
    ];

    // Request 1: Groq fails once then retries and succeeds (internal retry must NOT exceed groq limit=1)
    const first = await orchestrator.execute({
      candidates,
      request: {
        provider: "auto",
        messages: [{ role: "user", content: "Hi" }],
      },
    });
    expect(first.provider).toBe("groq");
    expect(groqFn).toHaveBeenCalledTimes(2);

    // Request 2: Groq provider limit (1) is now exhausted -> falls back to OpenAI without calling Groq
    const second = await orchestrator.execute({
      candidates,
      request: {
        provider: "auto",
        messages: [{ role: "user", content: "Hi" }],
      },
    });
    expect(second.provider).toBe("openai");
    expect(groqFn).toHaveBeenCalledTimes(2);
    expect(openaiFn).toHaveBeenCalledTimes(1);
  });
});

describe("Client RateLimitMiddleware HTTP Integration", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const mockClient = createInMemoryRedisMock(() => Date.now());
    const redisManager = createConnectedRedisManager(mockClient);
    await redisManager.connect();

    const rateLimiter = new RateLimiter({
      redisManager,
      logger: { log: () => {} },
    });

    const registry = new ProviderRegistry();
    registry.register({
      providerId: "groq",
      getDefaultModel: () => "openai/gpt-oss-20b",
      generateCompletion: vi.fn(async () => ({
        provider: "groq",
        model: "openai/gpt-oss-20b",
        content: "OK",
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        latencyMs: 10,
      })),
    });

    const app = createApp({
      redisManager,
      rateLimiter,
      chatService: new ChatService(registry, {
        logger: new NoopExecutionLogger(),
      }),
      enableClientRateLimit: true,
      enableApiKeyAuth: false,
    });

    // Note: default clientMaxRequests is 60, which is fine; let's also test middleware directly below
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("sets RateLimit-* headers on /api/v1/chat/completions", async () => {
    const res = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-client-id": "test-tenant-1",
      },
      body: JSON.stringify({
        provider: "groq",
        model: "default",
        messages: [{ role: "user", content: "Hello" }],
      }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("ratelimit-limit")).toBe("60");
    expect(res.headers.get("ratelimit-remaining")).toBe("59");
    expect(Number(res.headers.get("ratelimit-reset"))).toBeGreaterThan(0);
  });
});
