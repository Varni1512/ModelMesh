export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CircuitBreakerSnapshot {
  key: string;
  state: CircuitState;
  consecutiveFailures: number;
  openUntil?: number;
  activeHalfOpenProbes: number;
}

export interface CircuitPermit {
  key: string;
  isProbe: boolean;
  recordSuccess(now?: number): void;
  recordFailure(countsTowardCircuit: boolean, now?: number): void;
  release(): void;
}

export interface CircuitBreakerInterface {
  getState(key: string, now?: number): CircuitState;
  getSnapshot(key: string, now?: number): CircuitBreakerSnapshot;
  isAvailable(key: string, now?: number): boolean;
  acquirePermit(
    key: string,
    correlationId?: string,
    now?: number
  ): CircuitPermit | null;
  recordSuccess(key: string, now?: number, correlationId?: string): void;
  recordFailure(
    key: string,
    countsTowardCircuit?: boolean,
    now?: number,
    correlationId?: string
  ): void;
}
