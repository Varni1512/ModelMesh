export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAfterSeconds: number;
  currentCount: number;
  source: "redis" | "memory_fallback";
}

export interface RateLimiterInterface {
  consume(
    key: string,
    limit: number,
    windowSeconds: number
  ): Promise<RateLimitResult>;
}

export interface RateLimitLogEntry {
  timestamp: string;
  event:
    | "rate_limit.rejected"
    | "rate_limit.provider_rejected"
    | "rate_limit.fallback_memory"
    | "rate_limit.provider_allowed";
  scope: "client" | "provider";
  identifier: string;
  limit: number;
  currentCount: number;
  source: "redis" | "memory_fallback";
}

export interface RateLimitLogger {
  log(entry: RateLimitLogEntry): void;
}
