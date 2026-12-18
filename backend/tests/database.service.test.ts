import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { buildDatabaseUrlWithPool } from "../src/modules/database/database.health.js";
import { DatabaseService } from "../src/modules/database/database.service.js";
import type { DatabaseLogEvent } from "../src/modules/database/database.types.js";

function createMockPrisma(options?: {
  failConnect?: boolean;
  failQuery?: boolean;
}): PrismaClient {
  return {
    $connect: vi.fn(async () => {
      if (options?.failConnect) {
        throw new Error("Connection refused");
      }
    }),
    $disconnect: vi.fn(async () => {}),
    $queryRaw: vi.fn(async () => {
      if (options?.failQuery) {
        throw new Error("Query failed");
      }
      return [{ "?column?": 1 }];
    }),
  } as unknown as PrismaClient;
}

describe("DatabaseService", () => {
  const baseConfig = {
    url: "postgresql://modelmesh:modelmesh_dev@localhost:5432/modelmesh",
    poolSize: 10,
    connectTimeoutMs: 5000,
    enabled: true,
  };

  it("connects, reports healthy status, and disconnects gracefully", async () => {
    const mockPrisma = createMockPrisma();
    const logs: DatabaseLogEvent[] = [];
    const service = new DatabaseService({
      config: baseConfig,
      clientFactory: () => mockPrisma,
      logger: { log: (e) => logs.push(e) },
    });

    expect(await service.connect()).toBe(true);
    expect(service.isReady()).toBe(true);
    expect(service.getState()).toBe("connected");

    const health = await service.checkHealth();
    expect(health.enabled).toBe(true);
    expect(health.connected).toBe(true);
    expect(health.status).toBe("connected");
    expect(health.latencyMs).toBeGreaterThanOrEqual(0);

    await service.disconnect();
    expect(mockPrisma.$disconnect).toHaveBeenCalledTimes(1);
    expect(service.isReady()).toBe(false);
    expect(service.getState()).toBe("disconnected");
    expect(logs.some((l) => l.event === "database.disconnected")).toBe(true);
  });

  it("enters degraded mode without crashing when PostgreSQL is unavailable", async () => {
    const mockPrisma = createMockPrisma({ failConnect: true, failQuery: true });
    const logs: DatabaseLogEvent[] = [];
    const service = new DatabaseService({
      config: baseConfig,
      clientFactory: () => mockPrisma,
      logger: { log: (e) => logs.push(e) },
    });

    expect(await service.connect()).toBe(false);
    expect(service.isReady()).toBe(false);
    expect(service.getState()).toBe("degraded");
    expect(service.getClient()).toBeNull();

    const health = await service.checkHealth();
    expect(health.status).toBe("degraded");
    expect(health.connected).toBe(false);
    expect(logs.some((l) => l.event === "database.degraded")).toBe(true);
  });

  it("reports disabled status when database is disabled", async () => {
    const service = new DatabaseService({
      config: { ...baseConfig, enabled: false },
      logger: { log: () => {} },
    });

    expect(await service.connect()).toBe(false);
    expect(await service.checkHealth()).toEqual({
      enabled: false,
      connected: false,
      status: "disabled",
    });
  });

  it("appends pool and timeout parameters to PostgreSQL URL", () => {
    const url = buildDatabaseUrlWithPool(baseConfig.url, 15, 7000);
    expect(url).toContain("connection_limit=15");
    expect(url).toContain("connect_timeout=7");
  });
});
