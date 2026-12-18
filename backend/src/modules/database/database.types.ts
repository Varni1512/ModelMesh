export type DatabaseConnectionState =
  | "disabled"
  | "disconnected"
  | "connecting"
  | "connected"
  | "degraded";

export interface DatabaseConfig {
  url: string;
  poolSize: number;
  connectTimeoutMs: number;
  enabled: boolean;
}

export interface DatabaseHealthStatus {
  enabled: boolean;
  connected: boolean;
  status: "connected" | "degraded" | "disabled";
  latencyMs?: number;
}

export interface DatabaseLogEvent {
  timestamp: string;
  event:
    | "database.connected"
    | "database.degraded"
    | "database.disconnected"
    | "database.query_failed";
  state: DatabaseConnectionState;
  message?: string;
}

export interface DatabaseLogger {
  log(entry: DatabaseLogEvent): void;
}
