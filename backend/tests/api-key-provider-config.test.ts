import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { ApiKeyRepository } from "../src/modules/api-key/api-key.repository.js";
import {
  ApiKeyService,
  hashApiKey,
} from "../src/modules/api-key/api-key.service.js";
import type { DatabaseService } from "../src/modules/database/database.service.js";
import { ProviderConfigRepository } from "../src/modules/provider-config/provider-config.repository.js";
import { ProviderConfigService } from "../src/modules/provider-config/provider-config.service.js";
import { NotFoundError, ValidationError } from "../src/utils/errors.js";

function createMockDbService(prisma: unknown): DatabaseService {
  return {
    getClient: () => prisma as PrismaClient,
    isReady: () => true,
  } as unknown as DatabaseService;
}

describe("ApiKeyService", () => {
  const tenantA = "11111111-1111-4111-8111-111111111111";
  const tenantB = "22222222-2222-4222-8222-222222222222";

  it("generates cryptographic keys, stores only SHA-256 hash, and enforces revocation/expiration", async () => {
    const keys: any[] = [];
    const mockPrisma = {
      apiKey: {
        create: vi.fn(async ({ data }) => {
          const record = {
            id: `key-${keys.length + 1}`,
            ...data,
            lastUsedAt: null,
            revokedAt: null,
            createdAt: new Date(),
          };
          keys.push(record);
          return record;
        }),
        findFirst: vi.fn(
          async ({ where }) =>
            keys.find(
              (k) => k.id === where.id && k.tenantId === where.tenantId
            ) ?? null
        ),
        findMany: vi.fn(async ({ where }) =>
          keys.filter((k) => k.tenantId === where.tenantId)
        ),
        update: vi.fn(async ({ where, data }) => {
          const idx = keys.findIndex((k) => k.id === where.id);
          keys[idx] = { ...keys[idx], ...data };
          return keys[idx];
        }),
      },
    };

    const service = new ApiKeyService(
      new ApiKeyRepository(createMockDbService(mockPrisma))
    );

    const { apiKey, plaintextKey } = await service.createApiKey({
      tenantId: tenantA,
      name: "Production Key",
      expiresAt: new Date(Date.now() + 60_000),
    });

    expect(plaintextKey.startsWith("mm_live_")).toBe(true);
    expect(apiKey.keyPrefix).toBe(plaintextKey.slice(0, 12));
    expect((apiKey as unknown as Record<string, unknown>).keyHash).toBeUndefined();

    // Persisted record stores hash, never plaintext
    expect(keys[0].keyHash).toBe(hashApiKey(plaintextKey));
    expect(keys[0].keyHash).not.toBe(plaintextKey);
    expect(service.isKeyUsable(keys[0])).toBe(true);

    // Tenant isolation
    await expect(service.getKeyMetadata(apiKey.id, tenantB)).rejects.toThrow(
      NotFoundError
    );

    // Expiration check
    expect(
      service.isKeyUsable(keys[0], new Date(Date.now() + 120_000))
    ).toBe(false);

    // Revocation
    const revoked = await service.revokeKey(apiKey.id, tenantA);
    expect(revoked.revokedAt).not.toBeNull();
    expect(service.isKeyUsable(keys[0])).toBe(false);
  });
});

describe("ProviderConfigService", () => {
  const tenantId = "11111111-1111-4111-8111-111111111111";

  it("supports BYOK and MANAGED metadata without ever exposing encryptedCredentials", async () => {
    const configs: any[] = [];
    const mockPrisma = {
      providerConfiguration: {
        create: vi.fn(async ({ data }) => {
          const record = {
            id: `cfg-${configs.length + 1}`,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          configs.push(record);
          return record;
        }),
        findMany: vi.fn(async ({ where }) =>
          configs.filter((c) => c.tenantId === where.tenantId)
        ),
        findFirst: vi.fn(
          async ({ where }) =>
            configs.find(
              (c) => c.id === where.id && c.tenantId === where.tenantId
            ) ?? null
        ),
        update: vi.fn(async ({ where, data }) => {
          const idx = configs.findIndex((c) => c.id === where.id);
          configs[idx] = { ...configs[idx], ...data };
          return configs[idx];
        }),
      },
    };

    const service = new ProviderConfigService(
      new ProviderConfigRepository(createMockDbService(mockPrisma))
    );

    const byok = await service.createConfig({
      tenantId,
      provider: "OPENAI",
      mode: "BYOK",
      encryptedCredentials: "enc_v1_secret_blob",
    });
    expect(byok.hasCredentials).toBe(true);
    expect(
      (byok as unknown as Record<string, unknown>).encryptedCredentials
    ).toBeUndefined();

    await expect(
      service.createConfig({
        tenantId,
        provider: "GROQ",
        mode: "MANAGED",
        encryptedCredentials: "should_not_be_allowed",
      })
    ).rejects.toThrow(ValidationError);

    const managed = await service.createConfig({
      tenantId,
      provider: "GROQ",
      mode: "MANAGED",
    });
    expect(managed.hasCredentials).toBe(false);
  });
});
