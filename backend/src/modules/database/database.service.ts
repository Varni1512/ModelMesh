import type { PrismaClient } from "@prisma/client";
import { env } from "../../config/env.js";
import { buildDatabaseUrlWithPool } from "./database.health.js";
import type {
  DatabaseConfig,
  DatabaseConnectionState,
  DatabaseHealthStatus,
  DatabaseLogEvent,
  DatabaseLogger,
} from "./database.types.js";
import { createPrismaClient } from "./prisma.client.js";

class ConsoleDatabaseLogger implements DatabaseLogger {
  public log(entry: DatabaseLogEvent): void {
    console.log(JSON.stringify(entry));
  }
}

export interface DatabaseClientLike {
  $connect(): Promise<void>;
  $disconnect(): Promise<void>;
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
  $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T>;
}

export interface DatabaseServiceOptions {
  config?: DatabaseConfig;
  clientFactory?: (url: string) => PrismaClient;
  logger?: DatabaseLogger;
}

/**
 * Manages the Prisma / PostgreSQL connection lifecycle with graceful degradation,
 * health checks, and clean shutdown.
 */
export class DatabaseService {
  private readonly config: DatabaseConfig;
  private readonly clientFactory: (url: string) => PrismaClient;
  private readonly logger: DatabaseLogger;
  private client: PrismaClient | null = null;
  private state: DatabaseConnectionState;
  private connectPromise: Promise<boolean> | null = null;

  constructor(options: DatabaseServiceOptions = {}) {
    this.config = options.config ?? env.database;
    this.logger = options.logger ?? new ConsoleDatabaseLogger();
    this.state = this.config.enabled ? "disconnected" : "disabled";
    this.clientFactory =
      options.clientFactory ?? ((url) => createPrismaClient(url));
  }

  public getState(): DatabaseConnectionState {
    return this.state;
  }

  public isReady(): boolean {
    return (
      this.config.enabled && this.client !== null && this.state === "connected"
    );
  }

  public getClient(): PrismaClient | null {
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

    this.state = "connecting";

    this.connectPromise = (async () => {
      try {
        if (!this.client) {
          const pooledUrl = buildDatabaseUrlWithPool(
            this.config.url,
            this.config.poolSize,
            this.config.connectTimeoutMs
          );
          this.client = this.clientFactory(pooledUrl);
        }

        await this.client.$connect();
        await this.client.$queryRaw`SELECT 1`;
        this.state = "connected";
        this.logger.log({
          timestamp: new Date().toISOString(),
          event: "database.connected",
          state: this.state,
        });
        return true;
      } catch (error) {
        this.state = "degraded";
        this.logger.log({
          timestamp: new Date().toISOString(),
          event: "database.degraded",
          state: this.state,
          message:
            error instanceof Error
              ? error.message
              : "Failed to connect to PostgreSQL",
        });
        return false;
      } finally {
        this.connectPromise = null;
      }
    })();

    return this.connectPromise;
  }

  public async checkHealth(): Promise<DatabaseHealthStatus> {
    if (!this.config.enabled) {
      return {
        enabled: false,
        connected: false,
        status: "disabled",
      };
    }

    if (!this.client) {
      return {
        enabled: true,
        connected: false,
        status: "degraded",
      };
    }

    const start = performance.now();
    try {
      await this.client.$queryRaw`SELECT 1`;
      this.state = "connected";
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
    const activeClient = this.client;
    this.client = null;

    if (!activeClient) {
      this.state = this.config.enabled ? "disconnected" : "disabled";
      return;
    }

    try {
      await activeClient.$disconnect();
    } finally {
      this.state = this.config.enabled ? "disconnected" : "disabled";
      this.logger.log({
        timestamp: new Date().toISOString(),
        event: "database.disconnected",
        state: this.state,
      });
    }
  }
}
