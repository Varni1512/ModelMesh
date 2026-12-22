import { createClient } from "redis";
import { env } from "../../config/env.js";
import type {
  RedisClientLike,
  RedisConfig,
  RedisConnectionState,
  RedisHealthStatus,
  RedisLogEvent,
  RedisLogger,
} from "./redis.types.js";

class ConsoleRedisLogger implements RedisLogger {
  public log(entry: RedisLogEvent): void {
    console.log(JSON.stringify(entry));
  }
}

export interface RedisManagerOptions {
  config?: RedisConfig;
  clientFactory?: (config: RedisConfig) => RedisClientLike;
  logger?: RedisLogger;
  reconnectCooldownMs?: number;
}

/**
 * Manages a single shared Redis client lifecycle with graceful degradation,
 * bounded reconnection, health recovery, and clean shutdown.
 */
export class RedisManager {
  private readonly config: RedisConfig;
  private readonly clientFactory: (config: RedisConfig) => RedisClientLike;
  private readonly logger: RedisLogger;
  private readonly reconnectCooldownMs: number;
  private client: RedisClientLike | null = null;
  private connectPromise: Promise<boolean> | null = null;
  private state: RedisConnectionState;
  private shuttingDown = false;
  private lastConnectAttemptAt = 0;

  constructor(options: RedisManagerOptions = {}) {
    this.config = options.config ?? env.redis;
    this.logger = options.logger ?? new ConsoleRedisLogger();
    this.reconnectCooldownMs = options.reconnectCooldownMs ?? 5000;
    this.state = this.config.enabled ? "disconnected" : "disabled";
    this.clientFactory =
      options.clientFactory ??
      ((cfg) => {
        const useTls = cfg.url.startsWith("rediss://");
        return createClient({
          url: cfg.url,
          socket: {
            ...(useTls ? { tls: true as const, rejectUnauthorized: true } : {}),
            connectTimeout: cfg.connectTimeoutMs,
            reconnectStrategy: (retries) => {
              if (this.shuttingDown) {
                return false;
              }
              return Math.min(retries * 500, 5000);
            },
          },
        }) as unknown as RedisClientLike;
      });
  }

  public getState(): RedisConnectionState {
    return this.state;
  }

  public isReady(): boolean {
    if (!this.config.enabled || !this.client) {
      return false;
    }
    return Boolean(this.client.isReady ?? this.state === "connected");
  }

  public getClient(): RedisClientLike | null {
    if (!this.isReady()) {
      return null;
    }
    return this.client;
  }

  public async connect(): Promise<boolean> {
    if (!this.config.enabled) {
      this.state = "disabled";
      return false;
    }

    if (this.isReady()) {
      return true;
    }

    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.shuttingDown = false;
    this.state = "connecting";
    this.lastConnectAttemptAt = Date.now();

    this.connectPromise = (async () => {
      try {
        if (!this.client) {
          this.client = this.clientFactory(this.config);
          this.attachListeners(this.client);
        }

        await this.client.connect();
        this.state = "connected";
        this.logger.log({
          timestamp: new Date().toISOString(),
          event: "redis.connected",
          state: this.state,
        });
        return true;
      } catch (error) {
        this.state = "degraded";
        this.client = null;
        this.logger.log({
          timestamp: new Date().toISOString(),
          event: "redis.degraded",
          state: this.state,
          message:
            error instanceof Error
              ? error.message
              : "Failed to connect to Redis",
        });
        return false;
      } finally {
        this.connectPromise = null;
      }
    })();

    return this.connectPromise;
  }

  private attachListeners(client: RedisClientLike): void {
    client.on("ready", () => {
      this.state = "connected";
      this.logger.log({
        timestamp: new Date().toISOString(),
        event: "redis.connected",
        state: this.state,
      });
    });

    client.on("reconnecting", () => {
      this.state = "reconnecting";
      this.logger.log({
        timestamp: new Date().toISOString(),
        event: "redis.reconnecting",
        state: this.state,
      });
    });

    client.on("error", (err: unknown) => {
      if (this.state !== "degraded") {
        this.state = "degraded";
      }
      this.logger.log({
        timestamp: new Date().toISOString(),
        event: "redis.error",
        state: this.state,
        message: err instanceof Error ? err.message : "Redis client error",
      });
    });

    client.on("end", () => {
      if (!this.shuttingDown) {
        this.state = "degraded";
        this.client = null;
      }
    });
  }

  public async checkHealth(): Promise<RedisHealthStatus> {
    if (!this.config.enabled) {
      return {
        enabled: false,
        connected: false,
        status: "disabled",
      };
    }

    if (
      !this.isReady() &&
      !this.shuttingDown &&
      Date.now() - this.lastConnectAttemptAt >= this.reconnectCooldownMs
    ) {
      await this.connect();
    }

    const client = this.getClient();
    if (!client) {
      return {
        enabled: true,
        connected: false,
        status: "degraded",
      };
    }

    const start = performance.now();
    try {
      await client.ping();
      return {
        enabled: true,
        connected: true,
        status: "connected",
        latencyMs: Math.max(0, Math.round(performance.now() - start)),
      };
    } catch {
      this.state = "degraded";
      return {
        enabled: true,
        connected: false,
        status: "degraded",
      };
    }
  }

  public async disconnect(): Promise<void> {
    this.shuttingDown = true;
    const activeClient = this.client;
    this.client = null;

    if (!activeClient) {
      this.state = this.config.enabled ? "disconnected" : "disabled";
      return;
    }

    try {
      await activeClient.quit();
    } catch {
      activeClient.destroy?.();
    } finally {
      this.state = this.config.enabled ? "disconnected" : "disabled";
      this.logger.log({
        timestamp: new Date().toISOString(),
        event: "redis.disconnected",
        state: this.state,
      });
    }
  }
}
