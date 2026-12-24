import { createHash } from "node:crypto";
import type { ChatCompletionRequest } from "../../types/llm.types.js";
import type { RedisManager } from "../redis/redis.manager.js";
import type {
  CacheConfig,
  CachedCompletionPayload,
  CacheLogEntry,
  CacheLogger,
} from "./cache.types.js";

class ConsoleCacheLogger implements CacheLogger {
  public log(entry: CacheLogEntry): void {
    console.log(JSON.stringify(entry));
  }
}

export interface CacheServiceOptions {
  redisManager: RedisManager;
  config: CacheConfig;
  logger?: CacheLogger;
}

/**
 * Redis-backed intelligent response cache with deterministic SHA-256 keys,
 * per-client isolation, schema versioning, and graceful degradation.
 */
export class CacheService {
  private readonly redisManager: RedisManager;
  private readonly config: CacheConfig;
  private readonly logger: CacheLogger;

  constructor(options: CacheServiceOptions) {
    this.redisManager = options.redisManager;
    this.config = options.config;
    this.logger = options.logger ?? new ConsoleCacheLogger();
  }

  public getKeyVersion(): string {
    return this.config.keyVersion;
  }

  public getTtlSeconds(): number {
    return this.config.ttlSeconds;
  }

  public isCacheableRequest(request: ChatCompletionRequest): boolean {
    if (!this.config.enabled) {
      return false;
    }

    if (request.stream === true) {
      return false;
    }

    if (request.cache?.bypass === true) {
      return false;
    }

    return true;
  }

  public buildCacheKey(request: ChatCompletionRequest): string {
    const payload = {
      version: this.config.keyVersion,
      tenantId: request.tenantId ?? request.clientId ?? "unauthenticated",
      accountMode: request.accountMode ?? "MANAGED",
      provider: request.provider,
      model: request.model ?? "default",
      allowedModels: request.allowedModels ?? null,
      messages: request.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      temperature: request.temperature ?? null,
      maxTokens: request.maxTokens ?? null,
      routingStrategy: request.routingStrategy ?? null,
      routing: request.routing
        ? {
            strategy: request.routing.strategy ?? null,
            preferredProvider: request.routing.preferredProvider ?? null,
            preferredModel: request.routing.preferredModel ?? null,
            maxEstimatedCost: request.routing.maxEstimatedCost ?? null,
            maxLatencyMs: request.routing.maxLatencyMs ?? null,
            requiredCapabilities: request.routing.requiredCapabilities ?? null,
          }
        : null,
    };

    const digest = createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex");

    return `cache:chat:${this.config.keyVersion}:${digest}`;
  }

  public async get(
    request: ChatCompletionRequest
  ): Promise<CachedCompletionPayload | null> {
    if (!this.isCacheableRequest(request)) {
      if (this.config.enabled && request.cache?.bypass) {
        this.logger.log({
          timestamp: new Date().toISOString(),
          event: "cache.bypass",
          keyVersion: this.config.keyVersion,
        });
      }
      return null;
    }

    const client = this.redisManager.getClient();
    if (!client) {
      return null;
    }

    const key = this.buildCacheKey(request);
    const start = performance.now();

    try {
      const raw = await client.get(key);
      const latencyMs = Math.max(0, Math.round(performance.now() - start));

      if (!raw) {
        this.logger.log({
          timestamp: new Date().toISOString(),
          event: "cache.miss",
          keyVersion: this.config.keyVersion,
          latencyMs,
        });
        return null;
      }

      const parsed = JSON.parse(raw) as CachedCompletionPayload;
      if (
        typeof parsed.provider !== "string" ||
        typeof parsed.model !== "string" ||
        typeof parsed.content !== "string"
      ) {
        return null;
      }

      this.logger.log({
        timestamp: new Date().toISOString(),
        event: "cache.hit",
        keyVersion: this.config.keyVersion,
        latencyMs,
        provider: parsed.provider,
        model: parsed.model,
      });

      return parsed;
    } catch {
      this.logger.log({
        timestamp: new Date().toISOString(),
        event: "cache.read_failed",
        keyVersion: this.config.keyVersion,
      });
      return null;
    }
  }

  public async set(
    request: ChatCompletionRequest,
    response: CachedCompletionPayload
  ): Promise<void> {
    if (!this.isCacheableRequest(request)) {
      return;
    }

    const client = this.redisManager.getClient();
    if (!client) {
      return;
    }

    const key = this.buildCacheKey(request);
    const start = performance.now();

    try {
      await client.set(key, JSON.stringify(response), {
        EX: this.config.ttlSeconds,
      });
      const latencyMs = Math.max(0, Math.round(performance.now() - start));

      this.logger.log({
        timestamp: new Date().toISOString(),
        event: "cache.write",
        keyVersion: this.config.keyVersion,
        latencyMs,
        provider: response.provider,
        model: response.model,
      });
    } catch {
      this.logger.log({
        timestamp: new Date().toISOString(),
        event: "cache.write_failed",
        keyVersion: this.config.keyVersion,
      });
    }
  }
}
