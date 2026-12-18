import type { ChatCompletionResponse } from "../../types/llm.types.js";

export interface CacheConfig {
  enabled: boolean;
  ttlSeconds: number;
  keyVersion: string;
}

export interface CacheMetadata {
  hit: boolean;
  keyVersion: string;
  bypassed?: boolean;
  ttlSeconds?: number;
}

export interface CacheLogEntry {
  timestamp: string;
  event:
    | "cache.hit"
    | "cache.miss"
    | "cache.bypass"
    | "cache.write"
    | "cache.read_failed"
    | "cache.write_failed";
  keyVersion: string;
  latencyMs?: number;
  provider?: string;
  model?: string;
}

export interface CacheLogger {
  log(entry: CacheLogEntry): void;
}

export type CachedCompletionPayload = Omit<ChatCompletionResponse, "cache">;
