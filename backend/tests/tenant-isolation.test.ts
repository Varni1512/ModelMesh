import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { ApiKeyRepository } from "../src/modules/api-key/api-key.repository.js";
import { ApiKeyService } from "../src/modules/api-key/api-key.service.js";
import type { DatabaseService } from "../src/modules/database/database.service.js";
import { ProviderConfigRepository } from "../src/modules/provider-config/provider-config.repository.js";
import { ProviderConfigService } from "../src/modules/provider-config/provider-config.service.js";
import { UsageRepository } from "../src/modules/usage/usage.repository.js";
import { UsageService } from "../src/modules/usage/usage.service.js";
import { UserRepository } from "../src/modules/user/user.repository.js";
import { UserService } from "../src/modules/user/user.service.js";
import { NotFoundError } from "../src/utils/errors.js";

describe("Cross-Tenant Repository & Service Isolation", () => {
  const tenantA = "11111111-1111-4111-8111-111111111111";
  const tenantB = "22222222-2222-4222-8222-222222222222";

  const users = [
    {
      id: "user-b-1",
      tenantId: tenantB,
      email: "b@tenantb.test",
      name: "User B",
      role: "OWNER",
      status: "ACTIVE",
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];
  const apiKeys = [
    {
      id: "key-b-1",
      tenantId: tenantB,
      name: "Key B",
      keyPrefix: "mm_live_bbbb",
      keyHash: "hash_b",
      lastUsedAt: null,
      expiresAt: null,
      revokedAt: null,
      createdAt: new Date(),
    },
  ];
  const providerConfigs = [
    {
      id: "cfg-b-1",
      tenantId: tenantB,
      provider: "GROQ",
      mode: "MANAGED",
      encryptedCredentials: null,
      status: "ACTIVE",
      defaultModel: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];
  const usageRecords = [
    {
      id: "usage-b-1",
      tenantId: tenantB,
      apiKeyId: "key-b-1",
      provider: "GROQ",
      model: "openai/gpt-oss-20b",
      routingStrategy: "cost_optimized",
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
      estimatedCost: "0.00001000",
      latencyMs: 100,
      cacheHit: false,
      fallbackUsed: false,
      attemptCount: 1,
      status: "SUCCESS",
      errorCode: null,
      requestId: "req-b-1",
      createdAt: new Date(),
    },
  ];

  const mockPrisma = {
    user: {
      findMany: vi.fn(async ({ where }) =>
        users.filter((u) => u.tenantId === where.tenantId)
      ),
      findFirst: vi.fn(
        async ({ where }) =>
          users.find(
            (u) => u.id === where.id && u.tenantId === where.tenantId
          ) ?? null
      ),
    },
    apiKey: {
      findMany: vi.fn(async ({ where }) =>
        apiKeys.filter((k) => k.tenantId === where.tenantId)
      ),
      findFirst: vi.fn(
        async ({ where }) =>
          apiKeys.find(
            (k) => k.id === where.id && k.tenantId === where.tenantId
          ) ?? null
      ),
    },
    providerConfiguration: {
      findMany: vi.fn(async ({ where }) =>
        providerConfigs.filter((c) => c.tenantId === where.tenantId)
      ),
      findFirst: vi.fn(
        async ({ where }) =>
          providerConfigs.find(
            (c) => c.id === where.id && c.tenantId === where.tenantId
          ) ?? null
      ),
    },
    usageRecord: {
      findMany: vi.fn(async ({ where }) =>
        usageRecords.filter((r) => r.tenantId === where.tenantId)
      ),
      create: vi.fn(async ({ data }) => data),
    },
  };

  const dbService = {
    getClient: () => mockPrisma as unknown as PrismaClient,
    isReady: () => true,
  } as unknown as DatabaseService;

  it("prevents Tenant A from reading or modifying Tenant B users, keys, configs, or usage", async () => {
    const userService = new UserService(new UserRepository(dbService));
    const apiKeyService = new ApiKeyService(new ApiKeyRepository(dbService));
    const providerConfigService = new ProviderConfigService(
      new ProviderConfigRepository(dbService)
    );
    const usageService = new UsageService(new UsageRepository(dbService));

    // Users
    expect(await userService.listUsersByTenant(tenantA)).toEqual([]);
    await expect(
      userService.updateUser("user-b-1", tenantA, { role: "ADMIN" })
    ).rejects.toThrow(NotFoundError);

    // API Keys
    expect(await apiKeyService.listKeysByTenant(tenantA)).toEqual([]);
    await expect(
      apiKeyService.getKeyMetadata("key-b-1", tenantA)
    ).rejects.toThrow(NotFoundError);
    await expect(apiKeyService.revokeKey("key-b-1", tenantA)).rejects.toThrow(
      NotFoundError
    );
    await expect(apiKeyService.rotateKey("key-b-1", tenantA)).rejects.toThrow(
      NotFoundError
    );

    // Provider Configurations
    expect(await providerConfigService.listByTenant(tenantA)).toEqual([]);
    await expect(
      providerConfigService.updateStatus("cfg-b-1", tenantA, "INACTIVE")
    ).rejects.toThrow(NotFoundError);

    // Usage Records & Cross-Tenant API Key Association
    expect(await usageService.getTenantUsage(tenantA)).toEqual([]);
    await expect(
      usageService.recordUsage({
        tenantId: tenantA,
        apiKeyId: "key-b-1", // Belongs to Tenant B!
        provider: "GROQ",
        model: "openai/gpt-oss-20b",
        routingStrategy: "explicit",
        executionMode: "MANAGED",
        estimatedCost: "0.0001",
        latencyMs: 50,
        status: "SUCCESS",
        requestId: "req-cross",
      })
    ).rejects.toThrow("Cross-tenant API key association rejected");
  });
});
