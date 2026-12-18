import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { ApiKeyRepository } from "../src/modules/api-key/api-key.repository.js";
import {
  ApiKeyService,
  hashApiKey,
} from "../src/modules/api-key/api-key.service.js";
import { CacheService } from "../src/modules/cache/cache.service.js";
import { NoopExecutionLogger } from "../src/modules/execution/execution.logger.js";
import { RateLimiter } from "../src/modules/rate-limit/rate-limiter.js";
import { RedisManager } from "../src/modules/redis/redis.manager.js";
import type { RedisClientLike } from "../src/modules/redis/redis.types.js";
import type { UsageService } from "../src/modules/usage/usage.service.js";
import { ChatService } from "../src/services/chat.service.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";

function createInMemoryRedis(): RedisClientLike {
  const kv = new Map<string, string>();
  const counters = new Map<string, number>();

  return {
    isOpen: true,
    isReady: true,
    on: () => {},
    connect: async () => {},
    quit: async () => {},
    ping: async () => "PONG",
    get: async (k: string) => kv.get(k) ?? null,
    set: async (k: string, v: string) => {
      kv.set(k, v);
      return "OK";
    },
    del: async (k: string | string[]) => {
      const keys = Array.isArray(k) ? k : [k];
      let n = 0;
      for (const key of keys) if (kv.delete(key)) n++;
      return n;
    },
    eval: async (_script, { keys }) => {
      const key = keys[0];
      const next = (counters.get(key) ?? 0) + 1;
      counters.set(key, next);
      return [next, 60000];
    },
  };
}

describe("Gateway API-Key Authentication, Cache Isolation & Usage Attribution", () => {
  let server: Server;
  let baseUrl: string;
  const tenantA = "11111111-1111-4111-8111-111111111111";
  const tenantB = "22222222-2222-4222-8222-222222222222";

  const keyA = `mm_live_${"a".repeat(48)}`;
  const keyB = `mm_live_${"b".repeat(48)}`;
  const revokedKey = `mm_live_${"c".repeat(48)}`;
  const expiredKey = `mm_live_${"d".repeat(48)}`;
  const suspendedTenantKey = `mm_live_${"e".repeat(48)}`;

  const keyRecords = new Map<string, any>([
    [
      hashApiKey(keyA),
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        tenantId: tenantA,
        name: "Key A",
        keyPrefix: keyA.slice(0, 12),
        keyHash: hashApiKey(keyA),
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: null,
        createdAt: new Date(),
        tenant: { id: tenantA, slug: "tenant-a", status: "ACTIVE" },
      },
    ],
    [
      hashApiKey(keyB),
      {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        tenantId: tenantB,
        name: "Key B",
        keyPrefix: keyB.slice(0, 12),
        keyHash: hashApiKey(keyB),
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: null,
        createdAt: new Date(),
        tenant: { id: tenantB, slug: "tenant-b", status: "ACTIVE" },
      },
    ],
    [
      hashApiKey(revokedKey),
      {
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        tenantId: tenantA,
        name: "Revoked Key",
        keyPrefix: revokedKey.slice(0, 12),
        keyHash: hashApiKey(revokedKey),
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: new Date(),
        createdAt: new Date(),
        tenant: { id: tenantA, slug: "tenant-a", status: "ACTIVE" },
      },
    ],
    [
      hashApiKey(expiredKey),
      {
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        tenantId: tenantA,
        name: "Expired Key",
        keyPrefix: expiredKey.slice(0, 12),
        keyHash: hashApiKey(expiredKey),
        lastUsedAt: null,
        expiresAt: new Date(Date.now() - 10_000),
        revokedAt: null,
        createdAt: new Date(),
        tenant: { id: tenantA, slug: "tenant-a", status: "ACTIVE" },
      },
    ],
    [
      hashApiKey(suspendedTenantKey),
      {
        id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        tenantId: "99999999-9999-4999-8999-999999999999",
        name: "Suspended Key",
        keyPrefix: suspendedTenantKey.slice(0, 12),
        keyHash: hashApiKey(suspendedTenantKey),
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: null,
        createdAt: new Date(),
        tenant: {
          id: "99999999-9999-4999-8999-999999999999",
          slug: "suspended",
          status: "SUSPENDED",
        },
      },
    ],
  ]);

  const recordedUsage: any[] = [];
  const touchLastUsed = vi.fn(async () => {});

  beforeAll(async () => {
    const mockApiKeyRepo = {
      findByHashWithTenant: vi.fn(
        async (hash: string) => keyRecords.get(hash) ?? null
      ),
      touchLastUsed,
    } as unknown as ApiKeyRepository;

    const redisClient = createInMemoryRedis();
    const redisManager = new RedisManager({
      config: {
        url: "redis://localhost:6379",
        enabled: true,
        connectTimeoutMs: 1000,
      },
      clientFactory: () => redisClient,
      logger: { log: () => {} },
    });
    await redisManager.connect();

    const cacheService = new CacheService({
      redisManager,
      config: { enabled: true, ttlSeconds: 300, keyVersion: "v1" },
      logger: { log: () => {} },
    });
    const rateLimiter = new RateLimiter({
      redisManager,
      logger: { log: () => {} },
    });

    const mockUsageService = {
      recordUsageSafely: vi.fn(async (input: any) => {
        recordedUsage.push(input);
      }),
    } as unknown as UsageService;

    const registry = new ProviderRegistry();
    registry.register({
      providerId: "groq",
      getDefaultModel: () => "openai/gpt-oss-20b",
      generateCompletion: vi.fn(async () => ({
        provider: "groq" as const,
        model: "openai/gpt-oss-20b",
        content: "Authenticated response",
        usage: { promptTokens: 10, completionTokens: 15, totalTokens: 25 },
        latencyMs: 30,
      })),
    });

    const chatService = new ChatService(registry, {
      cacheService,
      usageService: mockUsageService,
      logger: new NoopExecutionLogger(),
    });

    const app = createApp({
      redisManager,
      rateLimiter,
      cacheService,
      apiKeyRepository: mockApiKeyRepo,
      apiKeyService: new ApiKeyService(mockApiKeyRepo),
      chatService,
      enableApiKeyAuth: true,
      enableClientRateLimit: true,
    });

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

  it("rejects unauthenticated requests (never inherits modelmesh-dev)", async () => {
    const res = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-client-id": "modelmesh-dev",
      },
      body: JSON.stringify({
        provider: "groq",
        model: "default",
        messages: [{ role: "user", content: "Hello" }],
      }),
    });

    expect(res.status).toBe(401);
    expect(recordedUsage).toHaveLength(0);
  });

  it("rejects invalid, revoked, expired API keys and suspended tenants", async () => {
    const invalidRes = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer mm_live_${"f".repeat(48)}`,
      },
      body: JSON.stringify({
        provider: "groq",
        messages: [{ role: "user", content: "Hi" }],
      }),
    });
    expect(invalidRes.status).toBe(401);

    const revokedRes = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${revokedKey}`,
      },
      body: JSON.stringify({
        provider: "groq",
        messages: [{ role: "user", content: "Hi" }],
      }),
    });
    expect(revokedRes.status).toBe(401);

    const expiredRes = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${expiredKey}`,
      },
      body: JSON.stringify({
        provider: "groq",
        messages: [{ role: "user", content: "Hi" }],
      }),
    });
    expect(expiredRes.status).toBe(401);

    const suspendedRes = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${suspendedTenantKey}`,
      },
      body: JSON.stringify({
        provider: "groq",
        messages: [{ role: "user", content: "Hi" }],
      }),
    });
    expect(suspendedRes.status).toBe(403);
  });

  it("attributes usage to authenticated tenantId/apiKeyId (ignoring body spoofing) and isolates cache per tenant", async () => {
    const payload = {
      provider: "groq",
      model: "openai/gpt-oss-20b",
      messages: [{ role: "user", content: "Isolated prompt" }],
      tenantId: tenantB, // Attempted spoofing by Tenant A!
      apiKeyId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    };

    // 1. Tenant A request -> miss, attributed to Tenant A
    const resA1 = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${keyA}`,
        "x-client-id": "spoofed-client",
      },
      body: JSON.stringify(payload),
    });
    const bodyA1 = (await resA1.json()) as any;
    expect(resA1.status).toBe(200);
    expect(bodyA1.data.cache.hit).toBe(false);
    expect(touchLastUsed).toHaveBeenCalledTimes(1);

    const lastUsage = recordedUsage[recordedUsage.length - 1];
    expect(lastUsage.tenantId).toBe(tenantA);
    expect(lastUsage.apiKeyId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");

    // 2. Tenant A repeat -> cache hit
    const resA2 = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${keyA}`,
      },
      body: JSON.stringify(payload),
    });
    const bodyA2 = (await resA2.json()) as any;
    expect(bodyA2.data.cache.hit).toBe(true);

    // 3. Tenant B identical prompt -> MUST be cache miss (no cross-tenant leakage)
    const resB = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${keyB}`,
      },
      body: JSON.stringify(payload),
    });
    const bodyB = (await resB.json()) as any;
    expect(resB.status).toBe(200);
    expect(bodyB.data.cache.hit).toBe(false);
  });
});
