export interface ProviderHealthSnapshot {
  providerId: string;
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
  recordFailure(providerId: string, now?: number): void;
  getHealthStatus(providerId: string, now?: number): ProviderHealthSnapshot;
  isEligible(providerId: string, now?: number): boolean;
}

export interface ProviderHealthOptions {
  windowSize?: number;
  consecutiveFailureThreshold?: number;
  cooldownMs?: number;
  unobservedScore?: number;
}

interface ProviderHealthRecord {
  recentOutcomes: boolean[];
  consecutiveFailures: number;
  lastSuccessAt?: number;
  lastFailureAt?: number;
  cooldownUntil?: number;
}

/**
 * Bounded in-memory provider health tracker with cooldown recovery.
 * Designed behind ProviderHealthTracker interface for future Redis persistence.
 */
export class InMemoryProviderHealthTracker implements ProviderHealthTracker {
  private readonly records = new Map<string, ProviderHealthRecord>();
  private readonly windowSize: number;
  private readonly consecutiveFailureThreshold: number;
  private readonly cooldownMs: number;
  private readonly unobservedScore: number;

  constructor(options: ProviderHealthOptions = {}) {
    this.windowSize = Math.max(1, options.windowSize ?? 50);
    this.consecutiveFailureThreshold = Math.max(
      1,
      options.consecutiveFailureThreshold ?? 3
    );
    this.cooldownMs = Math.max(0, options.cooldownMs ?? 30_000);
    this.unobservedScore = options.unobservedScore ?? 0.75;
  }

  private getOrCreateRecord(providerId: string): ProviderHealthRecord {
    let record = this.records.get(providerId);
    if (!record) {
      record = {
        recentOutcomes: [],
        consecutiveFailures: 0,
      };
      this.records.set(providerId, record);
    }
    return record;
  }

  private pushOutcome(record: ProviderHealthRecord, success: boolean): void {
    record.recentOutcomes.push(success);
    if (record.recentOutcomes.length > this.windowSize) {
      record.recentOutcomes.shift();
    }
  }

  public recordSuccess(providerId: string, now = Date.now()): void {
    const record = this.getOrCreateRecord(providerId);
    record.consecutiveFailures = 0;
    record.lastSuccessAt = now;
    record.cooldownUntil = undefined;
    this.pushOutcome(record, true);
  }

  public recordFailure(providerId: string, now = Date.now()): void {
    const record = this.getOrCreateRecord(providerId);
    record.consecutiveFailures += 1;
    record.lastFailureAt = now;
    this.pushOutcome(record, false);

    if (record.consecutiveFailures >= this.consecutiveFailureThreshold) {
      record.cooldownUntil = now + this.cooldownMs;
    }
  }

  public getHealthStatus(
    providerId: string,
    now = Date.now()
  ): ProviderHealthSnapshot {
    const record = this.records.get(providerId);
    if (!record || record.recentOutcomes.length === 0) {
      return {
        providerId,
        isEligible: true,
        inCooldown: false,
        isProbeEligible: false,
        hasObservations: false,
        successRate: 0,
        availabilityScore: this.unobservedScore,
        recentFailures: 0,
        consecutiveFailures: 0,
      };
    }

    const total = record.recentOutcomes.length;
    const successes = record.recentOutcomes.filter(Boolean).length;
    const recentFailures = total - successes;
    const successRate = successes / total;

    const cooldownUntil = record.cooldownUntil;
    const inCooldown = cooldownUntil !== undefined && now < cooldownUntil;
    const isProbeEligible = cooldownUntil !== undefined && !inCooldown;
    const isEligible = !inCooldown;

    // Penalize consecutive failures so degraded providers score lower than healthy ones
    const consecutivePenalty = Math.min(
      0.5,
      record.consecutiveFailures * 0.15
    );
    const availabilityScore = Math.max(
      0,
      Math.min(1, Number((successRate - consecutivePenalty).toFixed(4)))
    );

    return {
      providerId,
      isEligible,
      inCooldown,
      isProbeEligible,
      hasObservations: true,
      successRate: Number(successRate.toFixed(4)),
      availabilityScore,
      recentFailures,
      consecutiveFailures: record.consecutiveFailures,
      lastSuccessAt: record.lastSuccessAt,
      lastFailureAt: record.lastFailureAt,
    };
  }

  public isEligible(providerId: string, now = Date.now()): boolean {
    return this.getHealthStatus(providerId, now).isEligible;
  }
}
