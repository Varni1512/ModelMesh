import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { RedisManager } from "../src/modules/redis/redis.manager.js";
import type {
  RedisClientLike,
  RedisLogEvent,
} from "../src/modules/redis/redis.types.js";

function createMockRedisClient(options?: {
  failConnect?: boolean;
  failPing?: boolean;
}): RedisClientLike & EventEmitter {
  const emitter = new EventEmitter();
  const mock = Object.assign(emitter, {
    isOpen: false,
    isReady: false,
    connect: vi.fn(async () => {
      if (options?.failConnect) {
        throw new Error("ECONNREFUSED");
      }
      mock.isOpen = true;
      mock.isReady = true;
    }),
    quit: vi.fn(async () => {
      mock.isOpen = false;
      mock.isReady = false;
    }),
    destroy: vi.fn(() => {
      mock.isOpen = false;
      mock.isReady = false;
    }),
    ping: vi.fn(async () => {
      if (options?.failPing) {
        throw new Error("PING failed");
      }
      return "PONG";
    }),
    get: vi.fn(async () => null),
    set: vi.fn(async () => "OK"),
    del: vi.fn(async () => 0),
    eval: vi.fn(async () => [1, 60000]),
  });

  return mock;
}

describe("RedisManager", () => {
  it("connects once, reports healthy status, and shuts down gracefully", async () => {
    const mockClient = createMockRedisClient();
    const logs: RedisLogEvent[] = [];
    const manager = new RedisManager({
      config: {
        url: "redis://localhost:6379",
        enabled: true,
        connectTimeoutMs: 1000,
      },
      clientFactory: () => mockClient,
      logger: { log: (e) => logs.push(e) },
    });

    const connected = await manager.connect();
    expect(connected).toBe(true);
    expect(manager.isReady()).toBe(true);
    expect(manager.getState()).toBe("connected");

    const health = await manager.checkHealth();
    expect(health.enabled).toBe(true);
    expect(health.connected).toBe(true);
    expect(health.status).toBe("connected");

    await manager.disconnect();
    expect(mockClient.quit).toHaveBeenCalledTimes(1);
    expect(manager.isReady()).toBe(false);
    expect(manager.getState()).toBe("disconnected");
    expect(logs.some((l) => l.event === "redis.disconnected")).toBe(true);
  });

  it("enters degraded mode without crashing when connection fails", async () => {
    const mockClient = createMockRedisClient({ failConnect: true });
    const logs: RedisLogEvent[] = [];
    const manager = new RedisManager({
      config: {
        url: "redis://localhost:6379",
        enabled: true,
        connectTimeoutMs: 1000,
      },
      clientFactory: () => mockClient,
      logger: { log: (e) => logs.push(e) },
    });

    const connected = await manager.connect();
    expect(connected).toBe(false);
    expect(manager.isReady()).toBe(false);
    expect(manager.getState()).toBe("degraded");
    expect(manager.getClient()).toBeNull();

    const health = await manager.checkHealth();
    expect(health).toEqual({
      enabled: true,
      connected: false,
      status: "degraded",
    });
    expect(logs.some((l) => l.event === "redis.degraded")).toBe(true);
  });

  it("tracks reconnection events and transitions back to connected on ready", async () => {
    const mockClient = createMockRedisClient();
    const logs: RedisLogEvent[] = [];
    const manager = new RedisManager({
      config: {
        url: "redis://localhost:6379",
        enabled: true,
        connectTimeoutMs: 1000,
      },
      clientFactory: () => mockClient,
      logger: { log: (e) => logs.push(e) },
    });

    await manager.connect();
    mockClient.isReady = false;
    mockClient.emit("reconnecting");
    expect(manager.getState()).toBe("reconnecting");

    mockClient.isReady = true;
    mockClient.emit("ready");
    expect(manager.getState()).toBe("connected");
    expect(logs.some((l) => l.event === "redis.reconnecting")).toBe(true);
  });

  it("recovers via checkHealth after an initial connection failure once Redis becomes available", async () => {
    let shouldFail = true;
    const mockClient = createMockRedisClient();
    mockClient.connect = vi.fn(async () => {
      if (shouldFail) {
        throw new Error("ECONNREFUSED");
      }
      mockClient.isOpen = true;
      mockClient.isReady = true;
    });

    const manager = new RedisManager({
      config: {
        url: "redis://localhost:6379",
        enabled: true,
        connectTimeoutMs: 1000,
      },
      clientFactory: () => mockClient,
      logger: { log: () => {} },
      reconnectCooldownMs: 0,
    });

    expect(await manager.connect()).toBe(false);
    expect(manager.getState()).toBe("degraded");

    shouldFail = false;
    const recovered = await manager.checkHealth();
    expect(recovered.connected).toBe(true);
    expect(recovered.status).toBe("connected");
    expect(manager.getState()).toBe("connected");
  });

  it("reports disabled state when REDIS_ENABLED is false", async () => {
    const manager = new RedisManager({
      config: {
        url: "redis://localhost:6379",
        enabled: false,
        connectTimeoutMs: 1000,
      },
      logger: { log: () => {} },
    });

    expect(await manager.connect()).toBe(false);
    expect(await manager.checkHealth()).toEqual({
      enabled: false,
      connected: false,
      status: "disabled",
    });
  });
});
