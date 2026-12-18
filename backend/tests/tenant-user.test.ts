import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import type { DatabaseService } from "../src/modules/database/database.service.js";
import { TenantRepository } from "../src/modules/tenant/tenant.repository.js";
import { TenantService } from "../src/modules/tenant/tenant.service.js";
import { UserRepository } from "../src/modules/user/user.repository.js";
import { UserService } from "../src/modules/user/user.service.js";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../src/utils/errors.js";

function createMockDbService(prisma: unknown): DatabaseService {
  return {
    getClient: () => prisma as PrismaClient,
    isReady: () => true,
  } as unknown as DatabaseService;
}

describe("TenantRepository & TenantService", () => {
  it("creates, retrieves, updates status, and rejects duplicate slugs", async () => {
    const tenants = new Map<string, any>();
    const mockPrisma = {
      tenant: {
        create: vi.fn(async ({ data }) => {
          for (const existing of tenants.values()) {
            if (existing.slug === data.slug) {
              throw Object.assign(new Error("Unique constraint"), {
                code: "P2002",
              });
            }
          }
          const record = {
            id: "11111111-1111-4111-8111-111111111111",
            name: data.name,
            slug: data.slug,
            status: data.status ?? "ACTIVE",
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          tenants.set(record.id, record);
          return record;
        }),
        findUnique: vi.fn(async ({ where }) => {
          if (where.id) return tenants.get(where.id) ?? null;
          if (where.slug) {
            return (
              Array.from(tenants.values()).find((t) => t.slug === where.slug) ??
              null
            );
          }
          return null;
        }),
        update: vi.fn(async ({ where, data }) => {
          const existing = tenants.get(where.id);
          const updated = { ...existing, ...data, updatedAt: new Date() };
          tenants.set(where.id, updated);
          return updated;
        }),
      },
    };

    const service = new TenantService(
      new TenantRepository(createMockDbService(mockPrisma))
    );

    const created = await service.createTenant({
      name: "Acme Corp",
      slug: "acme-corp",
    });
    expect(created.slug).toBe("acme-corp");
    expect(created.status).toBe("ACTIVE");

    await expect(
      service.createTenant({ name: "Acme Duplicate", slug: "acme-corp" })
    ).rejects.toThrow(ConflictError);

    const fetched = await service.getTenantBySlug("acme-corp");
    expect(fetched.id).toBe(created.id);

    const suspended = await service.updateTenantStatus(created.id, "SUSPENDED");
    expect(suspended.status).toBe("SUSPENDED");

    await expect(
      service.createTenant({ name: "Bad", slug: "Invalid Slug!" })
    ).rejects.toThrow(ValidationError);
  });
});

describe("UserRepository & UserService", () => {
  it("enforces tenant relationship, duplicate email per tenant, and role/status updates", async () => {
    const users: any[] = [];
    const tenantA = "11111111-1111-4111-8111-111111111111";
    const tenantB = "22222222-2222-4222-8222-222222222222";

    const mockPrisma = {
      user: {
        create: vi.fn(async ({ data }) => {
          const dup = users.find(
            (u) => u.tenantId === data.tenantId && u.email === data.email
          );
          if (dup) {
            throw Object.assign(new Error("Unique constraint"), {
              code: "P2002",
            });
          }
          const record = {
            id: `user-${users.length + 1}`,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          users.push(record);
          return record;
        }),
        findMany: vi.fn(async ({ where }) =>
          users.filter((u) => u.tenantId === where.tenantId)
        ),
        findFirst: vi.fn(async ({ where }) =>
          users.find(
            (u) => u.id === where.id && u.tenantId === where.tenantId
          ) ?? null
        ),
        update: vi.fn(async ({ where, data }) => {
          const idx = users.findIndex((u) => u.id === where.id);
          users[idx] = { ...users[idx], ...data };
          return users[idx];
        }),
      },
    };

    const service = new UserService(
      new UserRepository(createMockDbService(mockPrisma))
    );

    const userA = await service.createUser({
      tenantId: tenantA,
      email: "alice@example.com",
      name: "Alice",
      role: "OWNER",
    });
    expect(userA.tenantId).toBe(tenantA);

    // Same email in different tenant is allowed
    const userB = await service.createUser({
      tenantId: tenantB,
      email: "alice@example.com",
      name: "Alice B",
    });
    expect(userB.tenantId).toBe(tenantB);

    // Duplicate email in same tenant is rejected
    await expect(
      service.createUser({
        tenantId: tenantA,
        email: "alice@example.com",
        name: "Alice Dup",
      })
    ).rejects.toThrow(ConflictError);

    // Tenant isolation: cannot update userA via tenantB
    await expect(
      service.updateUser(userA.id, tenantB, { role: "ADMIN" })
    ).rejects.toThrow(NotFoundError);

    const updated = await service.updateUser(userA.id, tenantA, {
      role: "ADMIN",
      status: "SUSPENDED",
    });
    expect(updated.role).toBe("ADMIN");
    expect(updated.status).toBe("SUSPENDED");
  });
});
