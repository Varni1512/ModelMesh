export type RedisConnectionState =
  | "disabled"
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "degraded";

export interface RedisConfig {
  url: string;
  enabled: boolean;
  connectTimeoutMs: number;
}

export interface RedisHealthStatus {
  enabled: boolean;
  connected: boolean;
  status: "connected" | "degraded" | "disabled";
  latencyMs?: number;
}

export interface RedisClientLike {
  isOpen?: boolean;
  isReady?: boolean;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  connect(): Promise<unknown>;
  quit(): Promise<unknown>;
  destroy?(): void;
  ping(): Promise<string>;
  get(key: string): Promise<string | null>;
  set(
    key: string,
    value: string,
    options?: { EX?: number; PX?: number }
  ): Promise<unknown>;
  del(key: string | string[]): Promise<number>;
  eval(
    script: string,
    options: { keys: string[]; arguments: string[] }
  ): Promise<unknown>;
}

export interface RedisLogEvent {
  timestamp: string;
  event:
    | "redis.connected"
    | "redis.reconnecting"
    | "redis.error"
    | "redis.degraded"
    | "redis.disconnected";
  state: RedisConnectionState;
  message?: string;
}

export interface RedisLogger {
  log(entry: RedisLogEvent): void;
}
