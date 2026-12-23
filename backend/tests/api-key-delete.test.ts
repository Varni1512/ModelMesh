import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { ApiKeyRepository } from "../src/modules/api-key/api-key.repository.js";
import { ApiKeyService } from "../src/modules/api-key/api-key.service.js";
import { createApiKeyAuthMiddleware } from "../src/modules/auth/auth.middleware.js";
import type { DatabaseService } from "../src/modules/database/database.service.js";
import { NotFoundError, UnauthorizedError } from "../src/utils/errors.js";

interface StoredKey {
  id: string;
  tenantId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  allowedModels: unknown;
  defaultRoutingStrategy: string;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

interface StoredUsage {
  id: string;
  tenantId: string;
  apiKeyId: string | null;
  model: string;
}

function createInMemoryDb() {
  const keys = new Map<string, StoredKey>();
  const usageRecords: StoredUsage[] = [];

  const mockPrisma = {
    apiKey: {
      create: vi.fn(async ({ data }: { data: any }) => {
        const record: StoredKey = {
          id: `key-${keys.size + 1}`,
          tenantId: data.tenantId,
          name: data.name,
          keyPrefix: data.keyPrefix,
          keyHash: data.keyHash,
          allowedModels: data.allowedModels ?? null,
          defaultRoutingStrategy: data.defaultRoutingStrategy ?? "balanced",
          lastUsedAt: null,
          expiresAt: data.expiresAt ?? null,
          revokedAt: null,
          createdAt: new Date(),
        };
        keys.set(record.id, record);
        return record;
      }),
      findFirst: vi.fn(async ({ where }: { where: { id: string; tenantId: string } }) => {
        const record = keys.get(where.id);
        if (!record || record.tenantId !== where.tenantId) return null;
        return record;
      }),
      findMany: vi.fn(async ({ where }: { where: { tenantId: string } }) => {
        return Array.from(keys.values()).filter((k) => k.tenantId === where.tenantId);
      }),
      findUnique: vi.fn(async ({ where }: { where: { keyHash: string } }) => {
        for (const k of keys.values()) {
          if (k.keyHash === where.keyHash) {
            return {
              ...k,
              tenant: {
                id: k.tenantId,
                slug: "tenant-slug",
                status: "ACTIVE",
                accountMode: "MANAGED",
              },
            };
          }
        }
        return null;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string; tenantId: string } }) => {
        const record = keys.get(where.id);
        if (!record || record.tenantId !== where.tenantId) {
          throw new Error("Record not found");
        }
        keys.delete(where.id);
        // Simulate Postgres ON DELETE SET NULL on usage_records.apiKeyId
        for (const u of usageRecords) {
          if (u.apiKeyId === where.id) {
            u.apiKeyId = null;
          }
        }
        return record;
      }),
    },
  };

  const databaseService = {
    getClient: () => mockPrisma as any,
  } as unknown as DatabaseService;

  return { databaseService, keys, usageRecords };
}

describe("API Key Permanent Deletion", () => {
  it("deletes a key owned by the tenant, preserves usage records, and never exposes keyHash", async () => {
    const { databaseService, keys, usageRecords } = createInMemoryDb();
    const repo = new ApiKeyRepository(databaseService);
    const service = new ApiKeyService(repo);

    const created = await service.createApiKey({
      tenantId: "00000000-0000-4000-8000-000000000001",
      name: "Temp App Key",
      environment: "dev",
      allowedModels: { groq: ["openai/gpt-oss-20b"] },
    });

    usageRecords.push({
      id: "usage-1",
      tenantId: "00000000-0000-4000-8000-000000000001",
      apiKeyId: created.apiKey.id,
      model: "openai/gpt-oss-20b",
    });

    const deleted = await service.deleteKeyPermanently(
      created.apiKey.id,
      "00000000-0000-4000-8000-000000000001"
    );

    expect(deleted.id).toBe(created.apiKey.id);
    expect((deleted as unknown as Record<string, unknown>).keyHash).toBeUndefined();
    expect(keys.has(created.apiKey.id)).toBe(false);

    // Historical usage record preserved with apiKeyId set to null
    expect(usageRecords).toHaveLength(1);
    expect(usageRecords[0].apiKeyId).toBeNull();
  });

  it("enforces tenant ownership when deleting a key", async () => {
    const { databaseService, keys } = createInMemoryDb();
    const repo = new ApiKeyRepository(databaseService);
    const service = new ApiKeyService(repo);

    const created = await service.createApiKey({
      tenantId: "00000000-0000-4000-8000-000000000001",
      name: "Tenant A Key",
      allowedModels: { groq: ["openai/gpt-oss-20b"] },
    });

    await expect(
      service.deleteKeyPermanently(
        created.apiKey.id,
        "00000000-0000-4000-8000-000000000002"
      )
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(keys.has(created.apiKey.id)).toBe(true);
  });

  it("handles repeated deletion and non-existent key IDs safely with NotFoundError", async () => {
    const { databaseService } = createInMemoryDb();
    const repo = new ApiKeyRepository(databaseService);
    const service = new ApiKeyService(repo);

    const created = await service.createApiKey({
      tenantId: "00000000-0000-4000-8000-000000000001",
      name: "One-time Key",
      allowedModels: { groq: ["openai/gpt-oss-20b"] },
    });

    await service.deleteKeyPermanently(
      created.apiKey.id,
      "00000000-0000-4000-8000-000000000001"
    );

    await expect(
      service.deleteKeyPermanently(
        created.apiKey.id,
        "00000000-0000-4000-8000-000000000001"
      )
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("immediately rejects gateway authentication for a permanently deleted API key", async () => {
    const { databaseService } = createInMemoryDb();
    const repo = new ApiKeyRepository(databaseService);
    const service = new ApiKeyService(repo);

    const created = await service.createApiKey({
      tenantId: "00000000-0000-4000-8000-000000000001",
      name: "Auth Test Key",
      environment: "dev",
      allowedModels: { groq: ["openai/gpt-oss-20b"] },
    });

    const middleware = createApiKeyAuthMiddleware({
      enabled: true,
      apiKeyRepository: repo,
    });

    const runAuth = (bearer: string) =>
      new Promise<unknown>((resolve) => {
        const req = {
          header: (name: string) =>
            name.toLowerCase() === "authorization" ? `Bearer ${bearer}` : undefined,
        } as unknown as Request;
        const res = { locals: {} } as unknown as Response;
        const next: NextFunction = (err?: unknown) => resolve(err ?? null);
        void middleware(req, res, next);
      });

    // Before deletion: succeeds
    expect(await runAuth(created.plaintextKey)).toBeNull();

    // Delete permanently
    await service.deleteKeyPermanently(
      created.apiKey.id,
      "00000000-0000-4000-8000-000000000001"
    );

    // After deletion: rejected with UnauthorizedError
    const err = await runAuth(created.plaintextKey);
    expect(err).toBeInstanceOf(UnauthorizedError);
  });
});
