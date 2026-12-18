import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { AuthService } from "../src/modules/auth/auth.service.js";
import { PasswordService } from "../src/modules/auth/password.service.js";
import type { RefreshTokenRepository } from "../src/modules/auth/refresh-token.repository.js";
import { TokenService } from "../src/modules/auth/token.service.js";
import type { DatabaseService } from "../src/modules/database/database.service.js";
import type { TenantRepository } from "../src/modules/tenant/tenant.repository.js";
import type { UserRepository } from "../src/modules/user/user.repository.js";
import { ForbiddenError } from "../src/utils/errors.js";

describe("Dashboard User Auth, Refresh Rotation, Reuse Detection & RBAC", () => {
  let server: Server;
  let baseUrl: string;

  const tenants = new Map<string, any>();
  const users = new Map<string, any>();
  const refreshTokens = new Map<string, any>();

  const passwordService = new PasswordService({
    memoryCost: 4096,
    timeCost: 1,
  });
  const tokenService = new TokenService({
    secret: "test-jwt-secret-at-least-32-characters-long",
    accessTtl: "15m",
    issuer: "modelmesh",
    audience: "modelmesh-api",
    refreshTtlDays: 7,
  });

  let authService: AuthService;

  beforeAll(async () => {
    const mockTx = {
      tenant: {
        create: vi.fn(async ({ data }: any) => {
          for (const t of tenants.values()) {
            if (t.slug === data.slug) {
              throw Object.assign(new Error("Unique"), { code: "P2002" });
            }
          }
          const t = {
            id: `11111111-1111-4111-8111-00000000000${tenants.size + 1}`,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          tenants.set(t.id, t);
          return t;
        }),
      },
      user: {
        create: vi.fn(async ({ data }: any) => {
          const u = {
            id: `22222222-2222-4222-8222-00000000000${users.size + 1}`,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          users.set(u.id, u);
          return u;
        }),
      },
    };

    const mockDb = {
      getClient: () => ({
        $transaction: async (fn: (tx: any) => Promise<any>) => fn(mockTx),
      }),
      isReady: () => true,
    } as unknown as DatabaseService;

    const mockTenantRepo = {
      findById: vi.fn(async (id: string) => tenants.get(id) ?? null),
    } as unknown as TenantRepository;

    const mockUserRepo = {
      findByIdAndTenant: vi.fn(async (id: string, tenantId: string) => {
        const u = users.get(id);
        return u && u.tenantId === tenantId ? u : null;
      }),
      findByEmailWithTenant: vi.fn(async (email: string) => {
        return Array.from(users.values())
          .filter((u) => u.email === email.toLowerCase())
          .map((u) => ({ ...u, tenant: tenants.get(u.tenantId) }));
      }),
      updateRoleAndStatus: vi.fn(
        async (id: string, tenantId: string, updates: any) => {
          const u = users.get(id);
          const updated = { ...u, ...updates, tenantId };
          users.set(id, updated);
          return updated;
        }
      ),
    } as unknown as UserRepository;

    const mockRefreshRepo = {
      create: vi.fn(async (data: any) => {
        const rec = {
          id: `rt-${refreshTokens.size + 1}`,
          ...data,
          revokedAt: null,
          replacedByTokenId: null,
          createdAt: new Date(),
        };
        refreshTokens.set(rec.tokenHash, rec);
        return rec;
      }),
      findByHash: vi.fn(
        async (hash: string) => refreshTokens.get(hash) ?? null
      ),
      rotate: vi.fn(async (existingId: string, _tid: string, nextData: any) => {
        for (const rec of refreshTokens.values()) {
          if (rec.id === existingId) {
            rec.revokedAt = new Date();
          }
        }
        const created = {
          id: `rt-${refreshTokens.size + 1}`,
          ...nextData,
          revokedAt: null,
          replacedByTokenId: null,
          createdAt: new Date(),
        };
        refreshTokens.set(created.tokenHash, created);
        return created;
      }),
      revokeFamily: vi.fn(async (familyId: string) => {
        for (const rec of refreshTokens.values()) {
          if (rec.familyId === familyId && !rec.revokedAt) {
            rec.revokedAt = new Date();
          }
        }
      }),
      revokeByHash: vi.fn(async (hash: string) => {
        const rec = refreshTokens.get(hash);
        if (rec) rec.revokedAt = new Date();
      }),
    } as unknown as RefreshTokenRepository;

    authService = new AuthService({
      databaseService: mockDb,
      tenantRepository: mockTenantRepo,
      userRepository: mockUserRepo,
      refreshTokenRepository: mockRefreshRepo,
      passwordService,
      tokenService,
    });

    const app = createApp({
      authService,
      tokenService,
      userRepository: mockUserRepo,
      tenantRepository: mockTenantRepo,
      enableClientRateLimit: false,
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

  it("registers a tenant + OWNER, logs in, rotates refresh token, detects reuse, and logs out", async () => {
    const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantName: "Auth Corp",
        tenantSlug: "auth-corp",
        name: "Owner User",
        email: "owner@authcorp.test",
        password: "StrongPassword123!",
      }),
    });
    const regBody = (await regRes.json()) as any;
    expect(regRes.status).toBe(201);
    expect(regBody.data.user.role).toBe("OWNER");
    expect(regBody.data.user.passwordHash).toBeUndefined();
    expect(regRes.headers.get("set-cookie")).toContain("mm_refresh_token=");

    // Wrong password & unknown account return generic 401
    const badPw = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner@authcorp.test",
        password: "WrongPassword",
      }),
    });
    expect(badPw.status).toBe(401);

    const unknownAcc = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "nobody@authcorp.test",
        password: "StrongPassword123!",
      }),
    });
    expect(unknownAcc.status).toBe(401);

    // Valid login
    const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner@authcorp.test",
        password: "StrongPassword123!",
      }),
    });
    const loginBody = (await loginRes.json()) as any;
    expect(loginRes.status).toBe(200);
    const firstRefresh = loginBody.data.refreshToken;
    const accessToken = loginBody.data.accessToken;

    // GET /auth/me with valid JWT
    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(meRes.status).toBe(200);

    // Invalid JWT signature rejected
    const badJwtRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: "Bearer invalid.jwt.token" },
    });
    expect(badJwtRes.status).toBe(401);

    // Refresh rotation
    const refRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: firstRefresh }),
    });
    const refBody = (await refRes.json()) as any;
    expect(refRes.status).toBe(200);
    const secondRefresh = refBody.data.refreshToken;
    expect(secondRefresh).not.toBe(firstRefresh);

    // Reuse detection: presenting firstRefresh again revokes entire family
    const reuseRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: firstRefresh }),
    });
    expect(reuseRes.status).toBe(401);

    // Second refresh token in same family is now also revoked!
    const afterReuseRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: secondRefresh }),
    });
    expect(afterReuseRes.status).toBe(401);

    // Logout
    const logoutRes = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: secondRefresh }),
    });
    expect(logoutRes.status).toBe(200);
  });

  it("enforces RBAC on /api/v1/keys and prevents privilege escalation", async () => {
    const tenantId = "11111111-1111-4111-8111-000000000001";
    const ownerId = "22222222-2222-4222-8222-000000000001";
    const adminId = "22222222-2222-4222-8222-000000000099";

    users.set(adminId, {
      id: adminId,
      tenantId,
      email: "admin@authcorp.test",
      name: "Admin",
      role: "ADMIN",
      status: "ACTIVE",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    users.set("viewer-1", {
      id: "viewer-1",
      tenantId,
      email: "viewer@authcorp.test",
      name: "Viewer",
      role: "VIEWER",
      status: "ACTIVE",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const viewerToken = await tokenService.signAccessToken({
      sub: "viewer-1",
      tid: tenantId,
      role: "VIEWER",
    });

    // VIEWER cannot create API keys (403)
    const viewerCreate = await fetch(`${baseUrl}/api/v1/keys`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${viewerToken}`,
      },
      body: JSON.stringify({ name: "Should Fail" }),
    });
    expect(viewerCreate.status).toBe(403);

    // ADMIN cannot modify OWNER or grant OWNER
    await expect(
      authService.updateTenantUserRoleOrStatus({
        actorUserId: adminId,
        actorRole: "ADMIN",
        tenantId,
        targetUserId: ownerId,
        role: "DEVELOPER",
      })
    ).rejects.toThrow(ForbiddenError);

    // User cannot modify their own role
    await expect(
      authService.updateTenantUserRoleOrStatus({
        actorUserId: adminId,
        actorRole: "ADMIN",
        tenantId,
        targetUserId: adminId,
        role: "OWNER",
      })
    ).rejects.toThrow(ForbiddenError);
  });
});
