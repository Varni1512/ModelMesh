import { env } from "../../config/env.js";
import { ClientRateLimitError } from "../../utils/errors.js";
import type { RedisManager } from "../redis/redis.manager.js";
import type { UsageRepository } from "./usage.repository.js";

export interface ManagedQuotaStatus {
  limit: number;
  used: number;
  remaining: number;
  windowHours: number;
  resetsAt: string;
}

const ACQUIRE_LUA = `
local current = tonumber(redis.call("GET", KEYS[1]) or "0")
local limit = tonumber(ARGV[1])
if current >= limit then
  return -1
end
local nextVal = redis.call("INCR", KEYS[1])
if nextVal == 1 then
  redis.call("EXPIRE", KEYS[1], tonumber(ARGV[2]))
end
return nextVal
`;

const RELEASE_LUA = `
local current = tonumber(redis.call("GET", KEYS[1]) or "0")
if current > 0 then
  return redis.call("DECR", KEYS[1])
end
return 0
`;

export interface ManagedQuotaServiceOptions {
  redisManager?: RedisManager;
  usageRepository?: UsageRepository;
  limit?: number;
  windowHours?: number;
}

/**
 * Enforces the Free Beta Managed API quota (default 15 successful requests per 24h window)
 * atomically per tenant across all API keys belonging to that tenant.
 */
export class ManagedQuotaService {
  private readonly redisManager?: RedisManager;
  private readonly usageRepository?: UsageRepository;
  private readonly limit: number;
  private readonly windowHours: number;
  private readonly memoryCounters = new Map<
    string,
    { count: number; expiresAt: number }
  >();
  private readonly seedInFlight = new Map<string, Promise<number>>();

  constructor(options: ManagedQuotaServiceOptions = {}) {
    this.redisManager = options.redisManager;
    this.usageRepository = options.usageRepository;
    this.limit = options.limit ?? env.billing.managedDailySuccessQuota;
    this.windowHours = options.windowHours ?? env.billing.managedQuotaWindowHours;
  }

  private getWindowBounds(nowMs = Date.now()): {
    bucketKey: string;
    windowSeconds: number;
    resetsAt: string;
    windowStart: Date;
  } {
    const windowMs = this.windowHours * 60 * 60 * 1000;
    const bucketIndex = Math.floor(nowMs / windowMs);
    const resetMs = (bucketIndex + 1) * windowMs;
    const windowStart = new Date(bucketIndex * windowMs);
    return {
      bucketKey: String(bucketIndex),
      windowSeconds: this.windowHours * 60 * 60,
      resetsAt: new Date(resetMs).toISOString(),
      windowStart,
    };
  }

  private makeRedisKey(tenantId: string, bucketKey: string): string {
    return `mm:quota:managed:${tenantId}:${bucketKey}`;
  }

  private async seedFromDbIfNeeded(
    tenantId: string,
    windowStart: Date
  ): Promise<number> {
    if (!this.usageRepository) return 0;
    try {
      return await this.usageRepository.countManagedSuccessSince(
        tenantId,
        windowStart
      );
    } catch {
      return 0;
    }
  }

  public async getQuotaStatus(tenantId: string): Promise<ManagedQuotaStatus> {
    const { bucketKey, resetsAt, windowStart } = this.getWindowBounds();
    const key = this.makeRedisKey(tenantId, bucketKey);
    const client = this.redisManager?.getClient();

    let used = 0;

    if (client) {
      try {
        const raw = await client.get(key);
        if (raw !== null) {
          used = Math.max(0, Number(raw) || 0);
        } else {
          used = await this.seedFromDbIfNeeded(tenantId, windowStart);
          if (used > 0) {
            await client.set(key, String(used), {
              EX: this.windowHours * 60 * 60,
            });
          }
        }
      } catch {
        used = await this.seedFromDbIfNeeded(tenantId, windowStart);
      }
    } else {
      const mem = this.memoryCounters.get(key);
      if (mem && mem.expiresAt > Date.now()) {
        used = mem.count;
      } else {
        used = await this.seedFromDbIfNeeded(tenantId, windowStart);
        this.memoryCounters.set(key, {
          count: used,
          expiresAt: new Date(resetsAt).getTime(),
        });
      }
    }

    return {
      limit: this.limit,
      used,
      remaining: Math.max(0, this.limit - used),
      windowHours: this.windowHours,
      resetsAt,
    };
  }

  public async tryAcquireSlot(tenantId: string): Promise<ManagedQuotaStatus> {
    const { bucketKey, windowSeconds, resetsAt, windowStart } =
      this.getWindowBounds();
    const key = this.makeRedisKey(tenantId, bucketKey);
    const client = this.redisManager?.getClient();

    if (client && typeof (client as unknown as { eval?: unknown }).eval === "function") {
      try {
        const evalFn = (
          client as unknown as {
            eval: (
              script: string,
              opts: { keys: string[]; arguments: string[] }
            ) => Promise<number>;
          }
        ).eval.bind(client);

        // Seed Redis key from DB on cold start if missing
        const existing = await client.get(key);
        if (existing === null) {
          const dbCount = await this.seedFromDbIfNeeded(tenantId, windowStart);
          if (dbCount > 0) {
            await client.set(key, String(dbCount), { EX: windowSeconds });
          }
        }

        const nextVal = await evalFn(ACQUIRE_LUA, {
          keys: [key],
          arguments: [String(this.limit), String(windowSeconds)],
        });

        if (Number(nextVal) === -1) {
          throw new ClientRateLimitError(
            `Managed API limit of ${this.limit} successful requests per ${this.windowHours} hours reached. Switch to BYOK mode or wait until ${resetsAt}.`
          );
        }

        const used = Number(nextVal);
        return {
          limit: this.limit,
          used,
          remaining: Math.max(0, this.limit - used),
          windowHours: this.windowHours,
          resetsAt,
        };
      } catch (err) {
        if (err instanceof ClientRateLimitError) {
          throw err;
        }
        // Fall through to in-memory atomic fallback on Redis error
      }
    }

    const nowMs = Date.now();
    let mem = this.memoryCounters.get(key);
    if (!mem || mem.expiresAt <= nowMs) {
      let pending = this.seedInFlight.get(key);
      if (!pending) {
        pending = this.seedFromDbIfNeeded(tenantId, windowStart).finally(() => {
          this.seedInFlight.delete(key);
        });
        this.seedInFlight.set(key, pending);
      }
      const dbCount = await pending;
      // Re-check synchronously after await so concurrent callers share the same counter object
      mem = this.memoryCounters.get(key);
      if (!mem || mem.expiresAt <= Date.now()) {
        mem = { count: dbCount, expiresAt: new Date(resetsAt).getTime() };
        this.memoryCounters.set(key, mem);
      }
    }

    if (mem.count >= this.limit) {
      throw new ClientRateLimitError(
        `Managed API limit of ${this.limit} successful requests per ${this.windowHours} hours reached. Switch to BYOK mode or wait until ${resetsAt}.`
      );
    }

    mem.count += 1;
    return {
      limit: this.limit,
      used: mem.count,
      remaining: Math.max(0, this.limit - mem.count),
      windowHours: this.windowHours,
      resetsAt,
    };
  }

  public async releaseSlot(tenantId: string): Promise<void> {
    const { bucketKey } = this.getWindowBounds();
    const key = this.makeRedisKey(tenantId, bucketKey);
    const client = this.redisManager?.getClient();

    if (client && typeof (client as unknown as { eval?: unknown }).eval === "function") {
      try {
        const evalFn = (
          client as unknown as {
            eval: (
              script: string,
              opts: { keys: string[]; arguments: string[] }
            ) => Promise<number>;
          }
        ).eval.bind(client);
        await evalFn(RELEASE_LUA, { keys: [key], arguments: [] });
        return;
      } catch {
        // Fall through to memory decrement
      }
    }

    const mem = this.memoryCounters.get(key);
    if (mem && mem.count > 0) {
      mem.count -= 1;
    }
  }
}
