import { describe, expect, it } from "vitest";
import { CircuitBreaker } from "../src/modules/execution/circuit-breaker.js";
import type { ExecutionLogEntry } from "../src/modules/execution/execution.types.js";

describe("CircuitBreaker", () => {
  it("starts CLOSED and opens after failureThreshold consecutive retryable failures", () => {
    const logs: ExecutionLogEntry[] = [];
    const breaker = new CircuitBreaker({
      failureThreshold: 3,
      openDurationMs: 30_000,
      halfOpenMaxProbes: 1,
      logger: { log: (entry) => logs.push(entry) },
    });

    expect(breaker.getState("groq", 1000)).toBe("CLOSED");
    expect(breaker.isAvailable("groq", 1000)).toBe(true);

    breaker.recordFailure("groq", true, 1000);
    breaker.recordFailure("groq", true, 1100);
    expect(breaker.getState("groq", 1200)).toBe("CLOSED");

    breaker.recordFailure("groq", true, 1300);
    expect(breaker.getState("groq", 1300)).toBe("OPEN");
    expect(breaker.isAvailable("groq", 1400)).toBe(false);
    expect(breaker.acquirePermit("groq", "req-1", 1400)).toBeNull();
    expect(logs.some((l) => l.event === "circuit.opened")).toBe(true);
  });

  it("transitions OPEN -> HALF_OPEN after cooldown, limits concurrent probes, and closes on probe success", () => {
    const breaker = new CircuitBreaker({
      failureThreshold: 2,
      openDurationMs: 10_000,
      halfOpenMaxProbes: 1,
    });

    breaker.recordFailure("groq", true, 1000);
    breaker.recordFailure("groq", true, 1100);
    expect(breaker.getState("groq", 5000)).toBe("OPEN");

    // Cooldown elapsed -> HALF_OPEN
    expect(breaker.getState("groq", 11_100)).toBe("HALF_OPEN");

    const probe1 = breaker.acquirePermit("groq", "req-1", 11_100);
    expect(probe1).not.toBeNull();
    expect(probe1?.isProbe).toBe(true);

    // Concurrent second request cannot bypass halfOpenMaxProbes=1
    const probe2 = breaker.acquirePermit("groq", "req-2", 11_150);
    expect(probe2).toBeNull();

    probe1?.recordSuccess(11_200);
    expect(breaker.getState("groq", 11_200)).toBe("CLOSED");
    expect(breaker.getSnapshot("groq", 11_200).consecutiveFailures).toBe(0);
  });

  it("reopens the circuit when a HALF_OPEN probe fails", () => {
    const breaker = new CircuitBreaker({
      failureThreshold: 2,
      openDurationMs: 5_000,
      halfOpenMaxProbes: 1,
    });

    breaker.recordFailure("groq", true, 1000);
    breaker.recordFailure("groq", true, 1100);

    const probe = breaker.acquirePermit("groq", "req-1", 6200);
    expect(probe?.isProbe).toBe(true);
    probe?.recordFailure(true, 6300);

    expect(breaker.getState("groq", 6300)).toBe("OPEN");
    expect(breaker.isAvailable("groq", 6400)).toBe(false);
  });

  it("resets consecutive failure counts on success and ignores permanent errors", () => {
    const breaker = new CircuitBreaker({
      failureThreshold: 3,
      openDurationMs: 10_000,
    });

    breaker.recordFailure("groq", true, 1000);
    breaker.recordFailure("groq", true, 1100);
    expect(breaker.getSnapshot("groq", 1200).consecutiveFailures).toBe(2);

    breaker.recordSuccess("groq", 1300);
    expect(breaker.getSnapshot("groq", 1300).consecutiveFailures).toBe(0);

    // Permanent errors must not open the circuit
    breaker.recordFailure("groq", false, 1400);
    breaker.recordFailure("groq", false, 1500);
    breaker.recordFailure("groq", false, 1600);
    expect(breaker.getState("groq", 1700)).toBe("CLOSED");
    expect(breaker.getSnapshot("groq", 1700).consecutiveFailures).toBe(0);
  });
});
