import { randomBytes } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { TokenService } from "../src/modules/auth/token.service.js";
import { CredentialEncryptionService } from "../src/modules/crypto/credential-encryption.service.js";
import { NoopExecutionLogger } from "../src/modules/execution/execution.logger.js";
import type { ProviderConfigRepository } from "../src/modules/provider-config/provider-config.repository.js";
import { ProviderConfigService } from "../src/modules/provider-config/provider-config.service.js";
import { ProviderCredentialValidator } from "../src/modules/provider-config/provider-credential.validator.js";
import { TenantProviderClientCache } from "../src/modules/provider-config/tenant-provider-cache.js";
import type { UsageService } from "../src/modules/usage/usage.service.js";
import { ChatService } from "../src/services/chat.service.js";
import { ProviderFactory } from "../src/services/providers/provider-factory.js";
import { createDefaultProviderRegistry } from "../src/services/providers/provider-registry.js";
import type { TenantRepository } from "../src/modules/tenant/tenant.repository.js";
import type { UserRepository } from "../src/modules/user/user.repository.js";
import { ProviderConfigurationError } from "../src/utils/errors.js";

describe("ProviderCredentialValidator", () => {
  it("classifies valid, invalid, quota-exhausted, and temporarily-unavailable keys accurately", async () => {
    const validator = new ProviderCredentialValidator({
      validateGroq: async () => {},
      validateOpenAI: async () => {
        throw Object.assign(new Error("Incorrect API key"), { status: 401 });
      },
      validateAnthropic: async () => {
        throw Object.assign(
          new Error("Your credit balance is too low to access the Anthropic API."),
          { status: 400 }
        );
      },
      validateGemini: async () => {
        throw new Error("ECONNRESET");
      },
    });

    expect((await validator.validate("GROQ", "gsk_ok")).status).toBe("VALID");
    expect((await validator.validate("OPENAI", "sk_bad")).status).toBe("INVALID");

    // Insufficient credits must NOT be marked INVALID
    const anthropicRes = await validator.validate("ANTHROPIC", "sk-ant-low");
    expect(anthropicRes.status).toBe("QUOTA_EXHAUSTED");

    const geminiRes = await validator.validate("GEMINI", "AIza_net");
    expect(geminiRes.status).toBe("TEMPORARILY_UNAVAILABLE");
  });
});

describe("BYOK Tenant Isolation, Dynamic Credential Execution & Provider API", () => {
  let server: Server;
  let baseUrl: string;

  const tenantA = "11111111-1111-4111-8111-111111111111";
  const tenantB = "22222222-2222-4222-8222-222222222222";
  const configs = new Map<string, any>();

  const encryptionService = new CredentialEncryptionService({
    currentVersion: "v1",
    masterKey: randomBytes(32).toString("hex"),
  });
  const tokenService = new TokenService({
    secret: "test-jwt-secret-at-least-32-characters-long",
  });
  const clientCache = new TenantProviderClientCache();

  const validator = new ProviderCredentialValidator({
    validateGroq: async () => {},
    validateOpenAI: async () => {},
  });

  const mockRepo = {
    upsertByokCredentials: vi.fn(async (params: any) => {
      const key = `${params.tenantId}:${params.provider}`;
      const existing = configs.get(key);
      const record = {
        id: existing?.id ?? `cfg-${configs.size + 1}`,
        tenantId: params.tenantId,
        provider: params.provider,
        mode: "BYOK",
        encryptedCredentials: params.encryptedCredentials,
        encryptionVersion: params.encryptionVersion,
        credentialStatus: "PENDING_VALIDATION",
        status: "ACTIVE",
        defaultModel: params.defaultModel ?? null,
        lastValidatedAt: null,
        lastUsedAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        createdAt: existing?.createdAt ?? new Date(),
        updatedAt: new Date(Date.now() + configs.size + 1),
      };
      configs.set(key, record);
      return record;
    }),
    findByTenant: vi.fn(async (tenantId: string) =>
      Array.from(configs.values()).filter((c) => c.tenantId === tenantId)
    ),
    findByTenantAndProvider: vi.fn(
      async (tenantId: string, provider: string) =>
        configs.get(`${tenantId}:${provider}`) ?? null
    ),
    updateByTenantAndProvider: vi.fn(
      async (tenantId: string, provider: string, data: any) => {
        const key = `${tenantId}:${provider}`;
        const existing = configs.get(key);
        if (!existing) throw new Error("Not found");
        const updated = {
          ...existing,
          ...data,
          updatedAt: new Date(existing.updatedAt.getTime() + 100),
        };
        configs.set(key, updated);
        return updated;
      }
    ),
  } as unknown as ProviderConfigRepository;

  const providerConfigService = new ProviderConfigService(mockRepo, {
    encryptionService,
    validator,
    clientCache,
    managedKeyResolver: (providerId) =>
      providerId === "gemini"
        ? { apiKey: "managed-gemini-key", defaultModel: "gemini-3-flash-preview" }
        : null,
  });

  const usedApiKeys: Array<{ providerId: string; apiKey: string }> = [];
  const recordedUsage: any[] = [];

  const mockFactory = {
    createProvider: vi.fn(),
    createProviderWithCredentials: vi.fn((providerId: any, creds: any) => ({
      providerId,
      getDefaultModel: () => creds.defaultModel || "openai/gpt-oss-20b",
      generateCompletion: vi.fn(async () => {
        usedApiKeys.push({ providerId, apiKey: creds.apiKey });
        return {
          provider: providerId,
          model: creds.defaultModel || "openai/gpt-oss-20b",
          content: `Response via ${creds.apiKey}`,
          usage: { promptTokens: 5, completionTokens: 10, totalTokens: 15 },
          latencyMs: 25,
        };
      }),
    })),
  } as unknown as ProviderFactory;

  const chatService = new ChatService(createDefaultProviderRegistry(), {
    providerConfigService,
    providerFactory: mockFactory,
    tenantClientCache: clientCache,
    usageService: {
      recordUsageSafely: vi.fn(async (input: any) => {
        recordedUsage.push(input);
      }),
    } as unknown as UsageService,
    logger: new NoopExecutionLogger(),
  });

  beforeAll(async () => {
    const mockUserRepo = {
      findByIdAndTenant: vi.fn(async (id: string, tid: string) => ({
        id,
        tenantId: tid,
        role: id.startsWith("viewer") ? "VIEWER" : "ADMIN",
        status: "ACTIVE",
      })),
    } as unknown as UserRepository;
    const mockTenantRepo = {
      findById: vi.fn(async (id: string) => ({
        id,
        status: "ACTIVE",
      })),
    } as unknown as TenantRepository;

    const app = createApp({
      providerConfigService,
      tokenService,
      userRepository: mockUserRepo,
      tenantRepository: mockTenantRepo,
      enableClientRateLimit: false,
      enableApiKeyAuth: false,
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

  it("executes Tenant A and Tenant B requests with their own isolated BYOK credentials and invalidates on rotation/revocation", async () => {
    await providerConfigService.setByokCredentials(tenantA, "GROQ", {
      apiKey: "gsk_tenant_A_secret_1",
      defaultModel: "openai/gpt-oss-20b",
    });
    await providerConfigService.setByokCredentials(tenantB, "GROQ", {
      apiKey: "gsk_tenant_B_secret_1",
      defaultModel: "openai/gpt-oss-20b",
    });

    // Tenant A execution uses Tenant A key & records executionMode=BYOK
    const resA = await chatService.createCompletion({
      provider: "groq",
      model: "openai/gpt-oss-20b",
      messages: [{ role: "user", content: "Hi A" }],
      tenantId: tenantA,
    });
    expect(resA.content).toBe("Response via gsk_tenant_A_secret_1");
    expect(resA.routing?.executionMode).toBe("BYOK");
    expect(recordedUsage[recordedUsage.length - 1].executionMode).toBe("BYOK");

    // Tenant B execution uses Tenant B key (never reuses Tenant A's SDK client)
    const resB = await chatService.createCompletion({
      provider: "groq",
      model: "openai/gpt-oss-20b",
      messages: [{ role: "user", content: "Hi B" }],
      tenantId: tenantB,
    });
    expect(resB.content).toBe("Response via gsk_tenant_B_secret_1");

    // Rotate Tenant A credential -> invalidates cached SDK client immediately
    await providerConfigService.rotateByokCredentials(tenantA, "GROQ", {
      apiKey: "gsk_tenant_A_secret_rotated",
    });
    const resARotated = await chatService.createCompletion({
      provider: "groq",
      model: "openai/gpt-oss-20b",
      messages: [{ role: "user", content: "Hi A2" }],
      tenantId: tenantA,
    });
    expect(resARotated.content).toBe("Response via gsk_tenant_A_secret_rotated");

    // Mixed BYOK + Managed: Tenant A can also route to managed Gemini
    const resManaged = await chatService.createCompletion({
      provider: "gemini",
      model: "gemini-3-flash-preview",
      messages: [{ role: "user", content: "Hi Gemini" }],
      tenantId: tenantA,
    });
    expect(resManaged.content).toBe("Response via managed-gemini-key");
    expect(resManaged.routing?.executionMode).toBe("MANAGED");

    // Revoke Tenant B Groq credential -> subsequent explicit Groq execution rejected
    await providerConfigService.revokeByokCredentials(tenantB, "GROQ");
    await expect(
      chatService.createCompletion({
        provider: "groq",
        model: "openai/gpt-oss-20b",
        messages: [{ role: "user", content: "Hi B2" }],
        tenantId: tenantB,
      })
    ).rejects.toThrow(ProviderConfigurationError);
  });

  it("enforces JWT auth, RBAC, and never exposes encrypted credentials on /api/v1/providers", async () => {
    // Unauthenticated rejected
    const unauth = await fetch(`${baseUrl}/api/v1/providers`);
    expect(unauth.status).toBe(401);

    const viewerToken = await tokenService.signAccessToken({
      sub: "viewer-1",
      tid: tenantA,
      role: "VIEWER",
    });
    const adminToken = await tokenService.signAccessToken({
      sub: "admin-1",
      tid: tenantA,
      role: "ADMIN",
    });

    // VIEWER cannot write credentials
    const viewerPost = await fetch(
      `${baseUrl}/api/v1/providers/openai/credentials`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${viewerToken}`,
        },
        body: JSON.stringify({ apiKey: "sk-viewer-should-fail" }),
      }
    );
    expect(viewerPost.status).toBe(403);

    // ADMIN can set, validate, and read metadata without ever seeing secrets
    const setRes = await fetch(
      `${baseUrl}/api/v1/providers/openai/credentials`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ apiKey: "sk-admin-secret-key-12345" }),
      }
    );
    const setBody = (await setRes.json()) as any;
    expect(setRes.status).toBe(201);
    expect(setBody.data.provider.hasCredentials).toBe(true);
    expect(setBody.data.provider.encryptedCredentials).toBeUndefined();
    expect(JSON.stringify(setBody)).not.toContain("sk-admin-secret-key-12345");

    const valRes = await fetch(
      `${baseUrl}/api/v1/providers/openai/validate`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    const valBody = (await valRes.json()) as any;
    expect(valRes.status).toBe(200);
    expect(valBody.data.provider.credentialStatus).toBe("VALID");
  });
});
