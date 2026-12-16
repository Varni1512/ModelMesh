export interface LatencyTracker {
  recordLatency(providerId: string, modelId: string, latencyMs: number): void;
  getAverageLatency(providerId: string, modelId: string): number | undefined;
  getEffectiveLatency(
    providerId: string,
    modelId: string,
    initialEstimateMs: number
  ): { latencyMs: number; observed: boolean };
  getSampleCount(providerId: string, modelId: string): number;
}

export interface InMemoryLatencyTrackerOptions {
  maxSamplesPerKey?: number;
}

/**
 * Bounded in-memory rolling latency tracker keyed by provider and model.
 * Designed behind LatencyTracker interface for future Redis-backed replacement.
 */
export class InMemoryLatencyTracker implements LatencyTracker {
  private readonly samples = new Map<string, number[]>();
  private readonly maxSamplesPerKey: number;

  constructor(options: InMemoryLatencyTrackerOptions = {}) {
    this.maxSamplesPerKey = Math.max(1, options.maxSamplesPerKey ?? 50);
  }

  private static makeKey(providerId: string, modelId: string): string {
    return `${providerId}:${modelId}`;
  }

  public recordLatency(
    providerId: string,
    modelId: string,
    latencyMs: number
  ): void {
    if (!Number.isFinite(latencyMs) || latencyMs < 0) {
      return;
    }

    const key = InMemoryLatencyTracker.makeKey(providerId, modelId);
    const list = this.samples.get(key) ?? [];
    list.push(latencyMs);

    if (list.length > this.maxSamplesPerKey) {
      list.shift();
    }

    this.samples.set(key, list);
  }

  public getAverageLatency(
    providerId: string,
    modelId: string
  ): number | undefined {
    const key = InMemoryLatencyTracker.makeKey(providerId, modelId);
    const list = this.samples.get(key);
    if (!list || list.length === 0) {
      return undefined;
    }

    const sum = list.reduce((acc, value) => acc + value, 0);
    return Math.round(sum / list.length);
  }

  public getEffectiveLatency(
    providerId: string,
    modelId: string,
    initialEstimateMs: number
  ): { latencyMs: number; observed: boolean } {
    const observedAvg = this.getAverageLatency(providerId, modelId);
    if (observedAvg !== undefined) {
      return { latencyMs: observedAvg, observed: true };
    }
    return { latencyMs: initialEstimateMs, observed: false };
  }

  public getSampleCount(providerId: string, modelId: string): number {
    const key = InMemoryLatencyTracker.makeKey(providerId, modelId);
    return this.samples.get(key)?.length ?? 0;
  }
}
