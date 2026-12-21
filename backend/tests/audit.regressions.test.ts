import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { ApiKeyRepository } from "../src/modules/api-key/api-key.repository.js";
import { hashApiKey } from "../src/modules/api-key/api-key.service.js";
import { NoopExecutionLogger } from "../src/modules/execution/execution.logger.js";
import { createPreAuthRateLimitMiddleware } from "../src/modules/rate-limit/rate-limit.middleware.js";
import { RateLimiter } from "../src/modules/rate-limit/rate-limiter.js";
import { RedisManager } from "../src/modules/redis/redis.manager.js";
import { ChatService } from "../src/services/chat.service.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";

describe("M8 Audit Remediation Regression Tests", () => {
  it("enforces pre-auth API-key rate limiting before PostgreSQL lookup", async () => {
    const redisManager = new RedisManager({
      config: { url: "redis://localhost:6379", enabled: false, connectTimeoutMs: 1000 },
      logger: { log: () => {} },
    });
    const rateLimiter = new RateLimiter({
      redisManager,
      logger: { log: () => {} },
    });

    const mw = createPreAuthRateLimitMiddleware({
      enabled: true,
      maxRequests: 2,
      windowSeconds: 60,
      rateLimiter,
    });

    const next = vi.fn();
    const res = { setHeader: vi.fn() } as any;
    const req = { ip: "127.0.0.1" } as any;

    await mw(req, res, next);
    await mw(req, res, next);
    await mw(req, res, next);

    expect(next).toHaveBeenCalledTimes(3);
    expect(next.mock.calls[0][0]).toBeUndefined();
    expect(next.mock.calls[1][0]).toBeUndefined();
    expect(next.mock.calls[2][0]?.statusCode).toBe(429);
  });

  it("enforces separate per-tenant and per-API-key rate limits", async () => {
    const redisManager = new RedisManager({
      config: { url: "redis://localhost:6379", enabled: false, connectTimeoutMs: 1000 },
      logger: { log: () => {} },
    });
    const rateLimiter = new RateLimiter({
      redisManager,
      logger: { log: () => {} },
    });

    const tenantId = "11111111-1111-4111-8111-111111111111";
    const key1 = `mm_live_${"1".repeat(48)}`;
    const key2 = `mm_live_${"2".repeat(48)}`;

    const mockApiKeyRepo = {
      findByHashWithTenant: vi.fn(async (hash: string) => {
        if (hash === hashApiKey(key1)) {
          return {
            id: "key-1",
            tenantId,
            keyPrefix: key1.slice(0, 12),
            keyHash: hash,
            revokedAt: null,
            expiresAt: null,
            lastUsedAt: new Date(),
            tenant: { id: tenantId, slug: "t1", status: "ACTIVE" },
          };
        }
        if (hash === hashApiKey(key2)) {
          return {
            id: "key-2",
            tenantId,
            keyPrefix: key2.slice(0, 12),
            keyHash: hash,
            revokedAt: null,
            expiresAt: null,
            lastUsedAt: new Date(),
            tenant: { id: tenantId, slug: "t1", status: "ACTIVE" },
          };
        }
        return null;
      }),
      touchLastUsed: vi.fn(async () => {}),
    } as unknown as ApiKeyRepository;

    const registry = new ProviderRegistry();
    registry.register({
      providerId: "groq",
      getDefaultModel: () => "openai/gpt-oss-20b",
      generateCompletion: vi.fn(async () => ({
        provider: "groq" as const,
        model: "openai/gpt-oss-20b",
        content: "ok",
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
        latencyMs: 5,
      })),
    });

    const app = createApp({
      redisManager,
      rateLimiter,
      apiKeyRepository: mockApiKeyRepo,
      chatService: new ChatService(registry, { logger: new NoopExecutionLogger() }),
      enableApiKeyAuth: true,
      enableClientRateLimit: true,
    });

    let server!: Server;
    let baseUrl = "";
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    try {
      // Exhaust key1's personal counter in rateLimiter manually up to 60 via direct consume
      for (let i = 0; i < 60; i++) {
        await rateLimiter.consume("rl:apikey:key-1", 60, 60);
      }

      // key1 is now rate limited (429), while key2 (same tenant, under tenant limit) still succeeds (200)
      const resKey1 = await fetch(`${baseUrl}/api/v1/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key1}`,
        },
        body: JSON.stringify({
          provider: "groq",
          messages: [{ role: "user", content: "Hi" }],
        }),
      });
      expect(resKey1.status).toBe(429);

      const resKey2 = await fetch(`${baseUrl}/api/v1/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key2}`,
        },
        body: JSON.stringify({
          provider: "groq",
          messages: [{ role: "user", content: "Hi" }],
        }),
      });
      expect(resKey2.status).toBe(200);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
});
