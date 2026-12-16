import type {
  CircuitBreakerInterface,
  CircuitBreakerSnapshot,
  CircuitPermit,
  CircuitState,
} from "./circuit-breaker.interface.js";
import { NoopExecutionLogger } from "./execution.logger.js";
import type { CircuitBreakerConfig, ExecutionLogger } from "./execution.types.js";

interface BreakerRecord {
  state: CircuitState;
  consecutiveFailures: number;
  openUntil?: number;
  activeHalfOpenProbes: number;
}

export interface CircuitBreakerOptions extends Partial<CircuitBreakerConfig> {
  logger?: ExecutionLogger;
}

/**
 * Per-key circuit breaker implementing CLOSED -> OPEN -> HALF_OPEN state machine
 * with bounded concurrent recovery probes.
 */
export class CircuitBreaker implements CircuitBreakerInterface {
  private readonly records = new Map<string, BreakerRecord>();
  private readonly failureThreshold: number;
  private readonly openDurationMs: number;
  private readonly halfOpenMaxProbes: number;
  private readonly logger: ExecutionLogger;

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = Math.max(1, options.failureThreshold ?? 3);
    this.openDurationMs = Math.max(0, options.openDurationMs ?? 30_000);
    this.halfOpenMaxProbes = Math.max(1, options.halfOpenMaxProbes ?? 1);
    this.logger = options.logger ?? new NoopExecutionLogger();
  }

  private getOrCreate(key: string): BreakerRecord {
    let record = this.records.get(key);
    if (!record) {
      record = {
        state: "CLOSED",
        consecutiveFailures: 0,
        activeHalfOpenProbes: 0,
      };
      this.records.set(key, record);
    }
    return record;
  }

  private refreshState(
    key: string,
    record: BreakerRecord,
    now: number,
    correlationId = "system"
  ): void {
    if (
      record.state === "OPEN" &&
      record.openUntil !== undefined &&
      now >= record.openUntil
    ) {
      record.state = "HALF_OPEN";
      record.activeHalfOpenProbes = 0;
      this.logger.log({
        timestamp: new Date(now).toISOString(),
        correlationId,
        event: "circuit.half_open",
        provider: key,
        state: "HALF_OPEN",
      });
    }
  }

  public getState(key: string, now = Date.now()): CircuitState {
    const record = this.getOrCreate(key);
    this.refreshState(key, record, now);
    return record.state;
  }

  public getSnapshot(key: string, now = Date.now()): CircuitBreakerSnapshot {
    const record = this.getOrCreate(key);
    this.refreshState(key, record, now);
    return {
      key,
      state: record.state,
      consecutiveFailures: record.consecutiveFailures,
      openUntil: record.openUntil,
      activeHalfOpenProbes: record.activeHalfOpenProbes,
    };
  }

  public isAvailable(key: string, now = Date.now()): boolean {
    const record = this.getOrCreate(key);
    this.refreshState(key, record, now);

    if (record.state === "CLOSED") {
      return true;
    }

    if (record.state === "HALF_OPEN") {
      return record.activeHalfOpenProbes < this.halfOpenMaxProbes;
    }

    return false;
  }

  public acquirePermit(
    key: string,
    correlationId = "system",
    now = Date.now()
  ): CircuitPermit | null {
    const record = this.getOrCreate(key);
    this.refreshState(key, record, now, correlationId);

    if (record.state === "OPEN") {
      return null;
    }

    let isProbe = false;
    if (record.state === "HALF_OPEN") {
      if (record.activeHalfOpenProbes >= this.halfOpenMaxProbes) {
        return null;
      }
      record.activeHalfOpenProbes += 1;
      isProbe = true;
    }

    let settled = false;

    return {
      key,
      isProbe,
      recordSuccess: (successNow = Date.now()) => {
        if (settled) return;
        settled = true;
        if (isProbe && record.activeHalfOpenProbes > 0) {
          record.activeHalfOpenProbes -= 1;
        }
        this.recordSuccess(key, successNow, correlationId);
      },
      recordFailure: (countsTowardCircuit: boolean, failNow = Date.now()) => {
        if (settled) return;
        settled = true;
        if (isProbe && record.activeHalfOpenProbes > 0) {
          record.activeHalfOpenProbes -= 1;
        }
        this.recordFailure(key, countsTowardCircuit, failNow, correlationId);
      },
      release: () => {
        if (settled) return;
        settled = true;
        if (isProbe && record.activeHalfOpenProbes > 0) {
          record.activeHalfOpenProbes -= 1;
        }
      },
    };
  }

  public recordSuccess(
    key: string,
    now = Date.now(),
    correlationId = "system"
  ): void {
    const record = this.getOrCreate(key);
    const previousState = record.state;

    record.consecutiveFailures = 0;
    record.openUntil = undefined;
    record.activeHalfOpenProbes = 0;
    record.state = "CLOSED";

    if (previousState !== "CLOSED") {
      this.logger.log({
        timestamp: new Date(now).toISOString(),
        correlationId,
        event: "circuit.closed",
        provider: key,
        state: "CLOSED",
      });
    }
  }

  public recordFailure(
    key: string,
    countsTowardCircuit = true,
    now = Date.now(),
    correlationId = "system"
  ): void {
    if (!countsTowardCircuit) {
      return;
    }

    const record = this.getOrCreate(key);
    record.consecutiveFailures += 1;

    if (
      record.state === "HALF_OPEN" ||
      record.consecutiveFailures >= this.failureThreshold
    ) {
      const wasOpen = record.state === "OPEN";
      record.state = "OPEN";
      record.openUntil = now + this.openDurationMs;
      record.activeHalfOpenProbes = 0;

      if (!wasOpen) {
        this.logger.log({
          timestamp: new Date(now).toISOString(),
          correlationId,
          event: "circuit.opened",
          provider: key,
          state: "OPEN",
        });
      }
    }
  }
}
