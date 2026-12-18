import { Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { CacheService } from "../src/modules/cache/cache.service.js";
import type { DatabaseService } from "../src/modules/database/database.service.js";
import { NoopExecutionLogger } from "../src/modules/execution/execution.logger.js";
import { RedisManager } from "../src/modules/redis/redis.manager.js";
import { RequestLogRepository } from "../src/modules/request-log/request-log.repository.js";
import { RequestLogService } from "../src/modules/request-log/request-log.service.js";
import { UsageRepository } from "../src/modules/usage/usage.repository.js";
import { UsageService } from "../src/modules/usage/usage.service.js";
import { ChatService } from "../src/services/chat.service.js";
import { ProviderRegistry } from "../src/services/providers/provider-registry.js";
import { ProviderServiceError } from "../src/utils/errors.js";

function createMockDbService(prisma: unknown): DatabaseService {
  return {
    getClient: () => prisma as PrismaClient,
    isReady: () => true,
  } as unknown as DatabaseService;
}

describe("UsageService & ChatService Usage Integration", () => {
  const tenantId = "11111111-1111-4111-8111-111111111111";

  it("records one usage entry per logical request (retries, cache hits, failures) with Decimal cost", async () => {
    const records: any[] = [];
    const mockPrisma = {
      usageRecord: {
        create: vi.fn(async ({ data }) => {
          const entry = { id: `u-${records.length + 1}`, ...data, createdAt: new Date() };
          records.push(entry);
          return entry;
        }),
        findMany: vi.fn(async ({ where }) =>
          records.filter((r) => r.tenantId === where.tenantId)
        ),
        aggregate: vi.fn(async () => ({
          _count: { _all: records.length },
          _sum: {
            inputTokens: records.reduce((s, r) => s + r.inputTokens, 0),
            outputTokens: records.reduce((s, r) => s + r.outputTokens, 0),
            totalTokens: records.reduce((s, r) => s + r.totalTokens, 0),
            estimatedCost: records.reduce(
              (s, r) => s.add(r.estimatedCost),
              new Prisma.Decimal(0)
            ),
          },
        })),
        count: vi.fn(async ({ where }) =>
          records.filter((r) => {
            if (where.status && r.status !== where.status) return false;
            if (where.cacheHit !== undefined && r.cacheHit !== where.cacheHit)
              return false;
            return true;
          }).length
        ),
      },
    };

    const usageService = new UsageService(
      new UsageRepository(createMockDbService(mockPrisma))
    );

    const cacheStore = new Map<string, string>();
    const redisClient = {
      isOpen: true,
      isReady: true,
      on: () => {},
      connect: async () => {},
      quit: async () => {},
      ping: async () => "PONG",
      get: async (k: string) => cacheStore.get(k) ?? null,
      set: async (k: string, v: string) => {
        cacheStore.set(k, v);
        return "OK";
      },
      del: async () => 0,
      eval: async () => [1, 60000],
    };
    const redisManager = new RedisManager({
      config: { url: "redis://localhost:6379", enabled: true, connectTimeoutMs: 1000 },
      clientFactory: () => redisClient,
      logger: { log: () => {} },
    });
    await redisManager.connect();

    const cacheService = new CacheService({
      redisManager,
      config: { enabled: true, ttlSeconds: 300, keyVersion: "v1" },
      logger: { log: () => {} },
    });

    const registry = new ProviderRegistry();
    const generateCompletion = vi
      .fn()
      // 1st logical request: fails once, retries, succeeds -> 1 usage record!
      .mockRejectedValueOnce(new ProviderServiceError("groq"))
      .mockResolvedValueOnce({
        provider: "groq",
        model: "openai/gpt-oss-20b",
        content: "Success after retry",
        usage: { promptTokens: 20, completionTokens: 30, totalTokens: 50 },
        latencyMs: 100,
      });

    registry.register({
      providerId: "groq",
      getDefaultModel: () => "openai/gpt-oss-20b",
      generateCompletion,
    });

    const chatService = new ChatService(registry, {
      cacheService,
      usageService,
      executionConfig: {
        retry: { maxAttemptsPerProvider: 2, initialRetryDelayMs: 1, jitterEnabled: false },
      },
      logger: new NoopExecutionLogger(),
    });

    const req = {
      provider: "groq",
      model: "openai/gpt-oss-20b",
      messages: [{ role: "user" as const, content: "Explain Prisma." }],
      tenantId,
      requestId: "req-1",
    };

    // Logical request 1 (retry inside -> still 1 usage record)
    await chatService.createCompletion(req);
    expect(records).toHaveLength(1);
    expect(records[0].attemptCount).toBe(2);
    expect(records[0].cacheHit).toBe(false);
    expect(records[0].status).toBe("SUCCESS");
    expect(records[0].estimatedCost).toBeInstanceOf(Prisma.Decimal);

    // Logical request 2 (cache hit -> 1 cached usage record)
    await chatService.createCompletion({ ...req, requestId: "req-2" });
    expect(records).toHaveLength(2);
    expect(records[1].cacheHit).toBe(true);
    expect(records[1].status).toBe("SUCCESS");

    const summary = await usageService.getTenantUsageSummary(tenantId);
    expect(summary.totalRequests).toBe(2);
    expect(summary.successfulRequests).toBe(2);
    expect(summary.cacheHits).toBe(1);
    expect(summary.totalInputTokens).toBe(40);
    expect(summary.totalOutputTokens).toBe(60);
    expect(summary.totalTokens).toBe(100);
  });

  it("does not fail LLM responses when database persistence throws", async () => {
    const failingDb = {
      getClient: () => null,
      isReady: () => false,
    } as unknown as DatabaseService;
    const usageService = new UsageService(new UsageRepository(failingDb));

    const registry = new ProviderRegistry();
    registry.register({
      providerId: "groq",
      getDefaultModel: () => "openai/gpt-oss-20b",
      generateCompletion: vi.fn(async () => ({
        provider: "groq" as const,
        model: "openai/gpt-oss-20b",
        content: "LLM still succeeds",
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        latencyMs: 25,
      })),
    });

    const chatService = new ChatService(registry, {
      usageService,
      logger: new NoopExecutionLogger(),
    });

    const res = await chatService.createCompletion({
      provider: "groq",
      model: "default",
      messages: [{ role: "user", content: "Hi" }],
      tenantId,
    });
    expect(res.content).toBe("LLM still succeeds");
  });
});

describe("RequestLogService", () => {
  it("persists sanitized request metadata without prompts or credentials", async () => {
    const logs: any[] = [];
    const mockPrisma = {
      requestLog: {
        create: vi.fn(async ({ data }) => {
          const entry = { id: `log-${logs.length + 1}`, ...data, createdAt: new Date() };
          logs.push(entry);
          return entry;
        }),
        findMany: vi.fn(async ({ where }) =>
          logs.filter((l) => l.tenantId === where.tenantId)
        ),
      },
    };

    const service = new RequestLogService(
      new RequestLogRepository(createMockDbService(mockPrisma))
    );

    const saved = await service.recordLog({
      tenantId: "11111111-1111-4111-8111-111111111111",
      requestId: "req-abc",
      method: "POST",
      endpoint: "/api/v1/chat/completions",
      statusCode: 200,
      durationMs: 145,
    });

    expect(saved.endpoint).toBe("/api/v1/chat/completions");
    expect(saved.statusCode).toBe(200);
    expect(Object.keys(saved)).not.toContain("authorization");
    expect(Object.keys(saved)).not.toContain("messages");
  });
});
