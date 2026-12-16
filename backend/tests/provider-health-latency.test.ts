import { describe, expect, it } from "vitest";
import { InMemoryLatencyTracker } from "../src/services/routing/latency-tracker.js";
import { InMemoryProviderHealthTracker } from "../src/services/routing/provider-health.js";

describe("InMemoryLatencyTracker", () => {
  it("never treats missing historical latency as zero and falls back to initial estimate", () => {
    const tracker = new InMemoryLatencyTracker();

    expect(tracker.getAverageLatency("groq", "llama-3.1-8b-instant")).toBeUndefined();
    expect(
      tracker.getEffectiveLatency("groq", "llama-3.1-8b-instant", 350)
    ).toEqual({ latencyMs: 350, observed: false });
  });

  it("computes bounded rolling average latency from recorded observations", () => {
    const tracker = new InMemoryLatencyTracker({ maxSamplesPerKey: 3 });

    tracker.recordLatency("groq", "m1", 100);
    tracker.recordLatency("groq", "m1", 200);
    tracker.recordLatency("groq", "m1", 300);
    tracker.recordLatency("groq", "m1", 400); // evicts 100

    expect(tracker.getSampleCount("groq", "m1")).toBe(3);
    expect(tracker.getAverageLatency("groq", "m1")).toBe(300);
    expect(tracker.getEffectiveLatency("groq", "m1", 999)).toEqual({
      latencyMs: 300,
      observed: true,
    });
  });
});

describe("InMemoryProviderHealthTracker", () => {
  it("does not permanently disable a provider after a single failure", () => {
    const tracker = new InMemoryProviderHealthTracker({
      consecutiveFailureThreshold: 3,
      cooldownMs: 10_000,
    });

    tracker.recordFailure("groq", 1000);
    const status = tracker.getHealthStatus("groq", 1001);

    expect(status.isEligible).toBe(true);
    expect(status.inCooldown).toBe(false);
    expect(status.consecutiveFailures).toBe(1);
  });

  it("enters cooldown after threshold failures and recovers after cooldown + success probe", () => {
    const tracker = new InMemoryProviderHealthTracker({
      consecutiveFailureThreshold: 2,
      cooldownMs: 5_000,
      windowSize: 10,
    });

    tracker.recordFailure("groq", 1000);
    tracker.recordFailure("groq", 1100);

    expect(tracker.isEligible("groq", 2000)).toBe(false);
    expect(tracker.getHealthStatus("groq", 2000).inCooldown).toBe(true);

    // After cooldown expires, provider is eligible for a controlled probe
    const probeStatus = tracker.getHealthStatus("groq", 6200);
    expect(probeStatus.isEligible).toBe(true);
    expect(probeStatus.isProbeEligible).toBe(true);

    // Successful probe resets consecutive failures and clears cooldown
    tracker.recordSuccess("groq", 6300);
    const recovered = tracker.getHealthStatus("groq", 6400);
    expect(recovered.consecutiveFailures).toBe(0);
    expect(recovered.inCooldown).toBe(false);
    expect(recovered.isProbeEligible).toBe(false);
  });

  it("distinguishes unobserved providers from observed healthy providers", () => {
    const tracker = new InMemoryProviderHealthTracker({ unobservedScore: 0.75 });

    const unobserved = tracker.getHealthStatus("openai");
    expect(unobserved.hasObservations).toBe(false);
    expect(unobserved.availabilityScore).toBe(0.75);

    tracker.recordSuccess("groq");
    const healthy = tracker.getHealthStatus("groq");
    expect(healthy.hasObservations).toBe(true);
    expect(healthy.availabilityScore).toBe(1);
  });
});
