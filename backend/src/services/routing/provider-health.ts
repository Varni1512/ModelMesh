import type {
  CircuitBreakerInterface,
  CircuitState,
} from "../../modules/execution/circuit-breaker.interface.js";
import { CircuitBreakerRegistry } from "../../modules/execution/circuit-breaker.registry.js";

export interface ProviderHealthSnapshot {
  providerId: string;
  circuitState: CircuitState;
  isEligible: boolean;
  inCooldown: boolean;
  isProbeEligible: boolean;
  hasObservations: boolean;
  successRate: number;
  availabilityScore: number;
  recentFailures: number;
  consecutiveFailures: number;
  lastSuccessAt?: number;
  lastFailureAt?: number;
}

export interface ProviderHealthTracker {
  recordSuccess(providerId: string, now?: number): void;
  recordFailure(
    providerId: string,
    now?: number,
    countsTowardCircuit?: boolean
  ): void;
  getHealthStatus(providerId: string, now?: number): ProviderHealthSnapshot;
  isEligible(providerId: string, now?: number): boolean;
  getCircuitBreaker(): CircuitBreakerInterface;
}

export interface ProviderHealthOptions {
  windowSize?: number;
  consecutiveFailureThreshold?: number;
  cooldownMs?: number;
  halfOpenMaxProbes?: number;
  unobservedScore?: number;
  circuitBreaker?: CircuitBreakerInterface;
}

interface ProviderOutcomeRecord {
  recentOutcomes: boolean[];
  lastSuccessAt?: number;
  lastFailureAt?: number;
}

/**
 * Authoritative in-memory provider health tracker backed by CircuitBreaker.
 * Combines bounded rolling availability metrics with circuit-breaker state.
 */
export class InMemoryProviderHealthTracker implements ProviderHealthTracker {
  private readonly records = new Map<string, ProviderOutcomeRecord>();
  private readonly windowSize: number;
  private readonly unobservedScore: number;
  private readonly circuitBreaker: CircuitBreakerInterface;

  constructor(options: ProviderHealthOptions = {}) {
    this.windowSize = Math.max(1, options.windowSize ?? 50);
    this.unobservedScore = options.unobservedScore ?? 0.75;
    this.circuitBreaker =
      options.circuitBreaker ??
      new CircuitBreakerRegistry({
        failureThreshold: options.consecutiveFailureThreshold ?? 3,
        openDurationMs: options.cooldownMs ?? 30_000,
        halfOpenMaxProbes: options.halfOpenMaxProbes ?? 1,
      });
  }

  public getCircuitBreaker(): CircuitBreakerInterface {
    return this.circuitBreaker;
  }

  private getOrCreateRecord(providerId: string): ProviderOutcomeRecord {
    let record = this.records.get(providerId);
    if (!record) {
      record = {
        recentOutcomes: [],
      };
      this.records.set(providerId, record);
    }
    return record;
  }

  private pushOutcome(record: ProviderOutcomeRecord, success: boolean): void {
    record.recentOutcomes.push(success);
    if (record.recentOutcomes.length > this.windowSize) {
      record.recentOutcomes.shift();
    }
  }

  public recordSuccess(providerId: string, now = Date.now()): void {
    const record = this.getOrCreateRecord(providerId);
    record.lastSuccessAt = now;
    this.pushOutcome(record, true);
    this.circuitBreaker.recordSuccess(providerId, now);
  }

  public recordFailure(
    providerId: string,
    now = Date.now(),
    countsTowardCircuit = true
  ): void {
    const record = this.getOrCreateRecord(providerId);
    record.lastFailureAt = now;
    if (countsTowardCircuit) {
      this.pushOutcome(record, false);
    }
    this.circuitBreaker.recordFailure(providerId, countsTowardCircuit, now);
  }

  public getHealthStatus(
    providerId: string,
    now = Date.now()
  ): ProviderHealthSnapshot {
    const breakerSnapshot = this.circuitBreaker.getSnapshot(providerId, now);
    const isEligible = this.circuitBreaker.isAvailable(providerId, now);
    const inCooldown = breakerSnapshot.state === "OPEN";
    const isProbeEligible = breakerSnapshot.state === "HALF_OPEN";

    const record = this.records.get(providerId);
    if (!record || record.recentOutcomes.length === 0) {
      return {
        providerId,
        circuitState: breakerSnapshot.state,
        isEligible,
        inCooldown,
        isProbeEligible,
        hasObservations: false,
        successRate: 0,
        availabilityScore: this.unobservedScore,
        recentFailures: 0,
        consecutiveFailures: breakerSnapshot.consecutiveFailures,
      };
    }

    const total = record.recentOutcomes.length;
    const successes = record.recentOutcomes.filter(Boolean).length;
    const recentFailures = total - successes;
    const successRate = successes / total;

    const consecutivePenalty = Math.min(
      0.5,
      breakerSnapshot.consecutiveFailures * 0.15
    );
    const availabilityScore = Math.max(
      0,
      Math.min(1, Number((successRate - consecutivePenalty).toFixed(4)))
    );

    return {
      providerId,
      circuitState: breakerSnapshot.state,
      isEligible,
      inCooldown,
      isProbeEligible,
      hasObservations: true,
      successRate: Number(successRate.toFixed(4)),
      availabilityScore,
      recentFailures,
      consecutiveFailures: breakerSnapshot.consecutiveFailures,
      lastSuccessAt: record.lastSuccessAt,
      lastFailureAt: record.lastFailureAt,
    };
  }

  public isEligible(providerId: string, now = Date.now()): boolean {
    return this.circuitBreaker.isAvailable(providerId, now);
  }
}
