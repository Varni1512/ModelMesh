import { describe, expect, it, vi } from "vitest";
import { CacheService } from "../src/modules/cache/cache.service.js";
import { NoopExecutionLogger } from "../src/modules/execution/execution.logger.js";
import { RedisManager } from "../src/modules/redis/redis.manager.js";
import type { RedisClientLike } from "../src/modules/redis/redis.types.js";
import { ChatService } from "../src/services/chat.service.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import type { ChatCompletionRequest } from "../src/types/llm.types.js";
import { ProviderServiceError } from "../src/utils/errors.js";

function createInMemoryCacheRedis(nowFn: () => number): {
  client: RedisClientLike;
  store: Map<string, { value: string; expiresAt: number }>;
} {
  const store = new Map<string, { value: string; expiresAt: number }>();

  const client: RedisClientLike = {
    isOpen: true,
    isReady: true,
    on: () => {},
    connect: async () => {},
    quit: async () => {},
    ping: async () => "PONG",
    get: async (key: string) => {
      const entry = store.get(key);
      if (!entry) return null;
      if (nowFn() >= entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    set: async (key: string, value: string, options?: { EX?: number }) => {
      const ttlMs = (options?.EX ?? 300) * 1000;
      store.set(key, { value, expiresAt: nowFn() + ttlMs });
      return "OK";
    },
    del: async (key: string | string[]) => {
      const keys = Array.isArray(key) ? key : [key];
      let removed = 0;
      for (const k of keys) {
        if (store.delete(k)) removed += 1;
      }
      return removed;
    },
    eval: async () => [1, 60000],
  };

  return { client, store };
}

describe("CacheService & ChatService Caching", () => {
  const baseRequest: ChatCompletionRequest = {
    provider: "groq",
    model: "openai/gpt-oss-20b",
    messages: [
      { role: "system", content: "You are concise." },
      { role: "user", content: "Explain caching." },
    ],
    temperature: 0.2,
    maxTokens: 200,
    clientId: "client:alpha",
  };

  it("generates isolated deterministic SHA-256 keys across models, parameters, and clients", () => {
    const manager = new RedisManager({
      config: { url: "redis://localhost:6379", enabled: false, connectTimeoutMs: 1000 },
      logger: { log: () => {} },
    });
    const cache = new CacheService({
      redisManager: manager,
      config: { enabled: true, ttlSeconds: 300, keyVersion: "v1" },
      logger: { log: () => {} },
    });

    const kBase = cache.buildCacheKey(baseRequest);
    const kSame = cache.buildCacheKey({ ...baseRequest });
    const kDiffModel = cache.buildCacheKey({
      ...baseRequest,
      model: "openai/gpt-oss-120b",
    });
    const kDiffTemp = cache.buildCacheKey({
      ...baseRequest,
      temperature: 0.9,
    });
    const kDiffClient = cache.buildCacheKey({
      ...baseRequest,
      clientId: "client:beta",
    });

    expect(kBase).toBe(kSame);
    expect(kBase).not.toBe(kDiffModel);
    expect(kBase).not.toBe(kDiffTemp);
    expect(kBase).not.toBe(kDiffClient);
  });

  it("handles cache miss, cache hit, TTL expiration, and cache bypass", async () => {
    let fakeNow = 1000;
    const { client } = createInMemoryCacheRedis(() => fakeNow);
    const manager = new RedisManager({
      config: { url: "redis://localhost:6379", enabled: true, connectTimeoutMs: 1000 },
      clientFactory: () => client,
      logger: { log: () => {} },
    });
    await manager.connect();

    const cacheService = new CacheService({
      redisManager: manager,
      config: { enabled: true, ttlSeconds: 60, keyVersion: "v1" },
      logger: { log: () => {} },
    });

    const generateCompletion = vi.fn(async () => ({
      provider: "groq" as const,
      model: "openai/gpt-oss-20b",
      content: "Cached response text",
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      latencyMs: 150,
    }));

    const registry = new ProviderRegistry();
    registry.register({
      providerId: "groq",
      getDefaultModel: () => "openai/gpt-oss-20b",
      generateCompletion,
    });

    const chatService = new ChatService(registry, {
      cacheService,
      logger: new NoopExecutionLogger(),
    });

    // 1. Cache miss
    const first = await chatService.createCompletion(baseRequest);
    expect(first.cache).toEqual({ hit: false, keyVersion: "v1" });
    expect(generateCompletion).toHaveBeenCalledTimes(1);

    // 2. Cache hit
    const second = await chatService.createCompletion(baseRequest);
    expect(second.cache).toEqual({
      hit: true,
      keyVersion: "v1",
      ttlSeconds: 60,
    });
    expect(second.content).toBe("Cached response text");
    expect(generateCompletion).toHaveBeenCalledTimes(1);

    // 3. Cache bypass
    const bypassed = await chatService.createCompletion({
      ...baseRequest,
      cache: { bypass: true },
    });
    expect(bypassed.cache).toEqual({
      hit: false,
      keyVersion: "v1",
      bypassed: true,
    });
    expect(generateCompletion).toHaveBeenCalledTimes(2);

    // 4. TTL expiration -> miss again
    fakeNow += 61_000;
    const afterExpiry = await chatService.createCompletion(baseRequest);
    expect(afterExpiry.cache?.hit).toBe(false);
    expect(generateCompletion).toHaveBeenCalledTimes(3);
  });

  it("never caches failed responses or streaming requests", async () => {
    const { client, store } = createInMemoryCacheRedis(() => Date.now());
    const manager = new RedisManager({
      config: { url: "redis://localhost:6379", enabled: true, connectTimeoutMs: 1000 },
      clientFactory: () => client,
      logger: { log: () => {} },
    });
    await manager.connect();

    const cacheService = new CacheService({
      redisManager: manager,
      config: { enabled: true, ttlSeconds: 60, keyVersion: "v1" },
      logger: { log: () => {} },
    });

    const generateCompletion = vi
      .fn()
      .mockRejectedValueOnce(new ProviderServiceError("groq"))
      .mockResolvedValueOnce({
        provider: "groq",
        model: "openai/gpt-oss-20b",
        content: "Streamed",
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        latencyMs: 20,
      });

    const registry = new ProviderRegistry();
    registry.register({
      providerId: "groq",
      getDefaultModel: () => "openai/gpt-oss-20b",
      generateCompletion,
    });

    const chatService = new ChatService(registry, {
      cacheService,
      executionConfig: { retry: { maxAttemptsPerProvider: 1 } },
      logger: new NoopExecutionLogger(),
    });

    await expect(chatService.createCompletion(baseRequest)).rejects.toThrow(
      ProviderServiceError
    );
    expect(store.size).toBe(0);

    await chatService.createCompletion({ ...baseRequest, stream: true });
    expect(store.size).toBe(0);
  });

  it("degrades gracefully when Redis read or write throws an error", async () => {
    const failingClient: RedisClientLike = {
      isOpen: true,
      isReady: true,
      on: () => {},
      connect: async () => {},
      quit: async () => {},
      ping: async () => "PONG",
      get: async () => {
        throw new Error("Redis read timeout");
      },
      set: async () => {
        throw new Error("Redis write timeout");
      },
      del: async () => 0,
      eval: async () => [1, 60000],
    };

    const manager = new RedisManager({
      config: { url: "redis://localhost:6379", enabled: true, connectTimeoutMs: 1000 },
      clientFactory: () => failingClient,
      logger: { log: () => {} },
    });
    await manager.connect();

    const cacheService = new CacheService({
      redisManager: manager,
      config: { enabled: true, ttlSeconds: 60, keyVersion: "v1" },
      logger: { log: () => {} },
    });

    const registry = new ProviderRegistry();
    registry.register({
      providerId: "groq",
      getDefaultModel: () => "openai/gpt-oss-20b",
      generateCompletion: vi.fn(async () => ({
        provider: "groq",
        model: "openai/gpt-oss-20b",
        content: "Still works",
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        latencyMs: 20,
      })),
    });

    const chatService = new ChatService(registry, {
      cacheService,
      logger: new NoopExecutionLogger(),
    });

    const res = await chatService.createCompletion(baseRequest);
    expect(res.content).toBe("Still works");
    expect(res.cache?.hit).toBe(false);
  });
});
