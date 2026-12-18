import type { RedisManager } from "../redis/redis.manager.js";
import type {
  RateLimiterInterface,
  RateLimitLogEntry,
  RateLimitLogger,
  RateLimitResult,
} from "./rate-limit.types.js";

const ATOMIC_FIXED_WINDOW_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { current, ttl }
`;

class ConsoleRateLimitLogger implements RateLimitLogger {
  public log(entry: RateLimitLogEntry): void {
    console.log(JSON.stringify(entry));
  }
}

interface MemoryBucket {
  count: number;
  resetAtMs: number;
}

export interface RateLimiterOptions {
  redisManager: RedisManager;
  logger?: RateLimitLogger;
  nowFn?: () => number;
  maxMemoryBuckets?: number;
}

/**
 * Distributed atomic rate limiter backed by Redis Lua scripts,
 * with a bounded in-memory fallback when Redis is unavailable.
 */
export class RateLimiter implements RateLimiterInterface {
  private readonly redisManager: RedisManager;
  private readonly logger: RateLimitLogger;
  private readonly nowFn: () => number;
  private readonly maxMemoryBuckets: number;
  private readonly memoryBuckets = new Map<string, MemoryBucket>();

  constructor(options: RateLimiterOptions) {
    this.redisManager = options.redisManager;
    this.logger = options.logger ?? new ConsoleRateLimitLogger();
    this.nowFn = options.nowFn ?? Date.now;
    this.maxMemoryBuckets = Math.max(100, options.maxMemoryBuckets ?? 10_000);
  }

  public async consume(
    key: string,
    limit: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    const windowMs = Math.max(1000, windowSeconds * 1000);
    const client = this.redisManager.getClient();

    if (client) {
      try {
        const raw = await client.eval(ATOMIC_FIXED_WINDOW_LUA, {
          keys: [key],
          arguments: [String(windowMs)],
        });

        if (Array.isArray(raw) && raw.length >= 2) {
          const currentCount = Number(raw[0]);
          const ttlMs = Math.max(0, Number(raw[1]));
          const allowed = currentCount <= limit;
          const remaining = Math.max(0, limit - currentCount);
          const resetAfterSeconds = Math.max(1, Math.ceil(ttlMs / 1000));

          return {
            allowed,
            limit,
            remaining,
            resetAfterSeconds,
            currentCount,
            source: "redis",
          };
        }
      } catch {
        this.logger.log({
          timestamp: new Date(this.nowFn()).toISOString(),
          event: "rate_limit.fallback_memory",
          scope: key.startsWith("rl:provider:") ? "provider" : "client",
          identifier: key,
          limit,
          currentCount: 0,
          source: "memory_fallback",
        });
      }
    }

    return this.consumeInMemory(key, limit, windowMs);
  }

  private consumeInMemory(
    key: string,
    limit: number,
    windowMs: number
  ): RateLimitResult {
    const now = this.nowFn();
    const existing = this.memoryBuckets.get(key);

    if (!existing || now >= existing.resetAtMs) {
      if (this.memoryBuckets.size >= this.maxMemoryBuckets) {
        const oldestKey = this.memoryBuckets.keys().next().value;
        if (oldestKey !== undefined) {
          this.memoryBuckets.delete(oldestKey);
        }
      }

      const fresh: MemoryBucket = { count: 1, resetAtMs: now + windowMs };
      this.memoryBuckets.set(key, fresh);

      return {
        allowed: 1 <= limit,
        limit,
        remaining: Math.max(0, limit - 1),
        resetAfterSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
        currentCount: 1,
        source: "memory_fallback",
      };
    }

    existing.count += 1;
    const remainingMs = Math.max(0, existing.resetAtMs - now);

    return {
      allowed: existing.count <= limit,
      limit,
      remaining: Math.max(0, limit - existing.count),
      resetAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
      currentCount: existing.count,
      source: "memory_fallback",
    };
  }
}
