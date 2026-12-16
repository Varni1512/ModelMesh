import { CircuitBreaker, type CircuitBreakerOptions } from "./circuit-breaker.js";
import type {
  CircuitBreakerInterface,
  CircuitBreakerSnapshot,
  CircuitPermit,
  CircuitState,
} from "./circuit-breaker.interface.js";

/**
 * Registry facade providing centralized access to circuit breaker state per provider.
 */
export class CircuitBreakerRegistry implements CircuitBreakerInterface {
  private readonly breaker: CircuitBreaker;

  constructor(options: CircuitBreakerOptions = {}) {
    this.breaker = new CircuitBreaker(options);
  }

  public getState(key: string, now?: number): CircuitState {
    return this.breaker.getState(key, now);
  }

  public getSnapshot(key: string, now?: number): CircuitBreakerSnapshot {
    return this.breaker.getSnapshot(key, now);
  }

  public isAvailable(key: string, now?: number): boolean {
    return this.breaker.isAvailable(key, now);
  }

  public acquirePermit(
    key: string,
    correlationId?: string,
    now?: number
  ): CircuitPermit | null {
    return this.breaker.acquirePermit(key, correlationId, now);
  }

  public recordSuccess(
    key: string,
    now?: number,
    correlationId?: string
  ): void {
    this.breaker.recordSuccess(key, now, correlationId);
  }

  public recordFailure(
    key: string,
    countsTowardCircuit = true,
    now?: number,
    correlationId?: string
  ): void {
    this.breaker.recordFailure(key, countsTowardCircuit, now, correlationId);
  }
}
