import type {
  EvaluatedCandidate,
  RoutingStrategy,
  StrategyWeights,
} from "./routing.types.js";

export const DEFAULT_STRATEGY_WEIGHTS: StrategyWeights = {
  cost: 0.4,
  latency: 0.35,
  availability: 0.25,
};

export interface StrategySelectionResult {
  selected: EvaluatedCandidate;
  reason: string;
}

export interface StrategyRankingResult {
  ranked: EvaluatedCandidate[];
  reason: string;
}

function normalizeWeights(
  weights?: Partial<StrategyWeights>
): StrategyWeights {
  const rawCost = weights?.cost ?? DEFAULT_STRATEGY_WEIGHTS.cost;
  const rawLatency = weights?.latency ?? DEFAULT_STRATEGY_WEIGHTS.latency;
  const rawAvailability =
    weights?.availability ?? DEFAULT_STRATEGY_WEIGHTS.availability;

  const total = rawCost + rawLatency + rawAvailability;
  if (total <= 0) {
    return DEFAULT_STRATEGY_WEIGHTS;
  }

  return {
    cost: rawCost / total,
    latency: rawLatency / total,
    availability: rawAvailability / total,
  };
}

function compareByPriorityAndId(
  a: EvaluatedCandidate,
  b: EvaluatedCandidate
): number {
  if (a.priorityIndex !== b.priorityIndex) {
    return a.priorityIndex - b.priorityIndex;
  }
  return a.model.modelId.localeCompare(b.model.modelId);
}

/**
 * Selects the winning candidate from eligible candidates according to the active strategy.
 *
 * Balanced scoring formula (all normalized to [0, 1], higher is better):
 *   costScore = maxCost === minCost ? 1 : (maxCost - cost) / (maxCost - minCost)
 *   latencyScore = maxLat === minLat ? 1 : (maxLat - latency) / (maxLat - minLat)
 *   availabilityScore = candidate.availabilityScore
 *   totalScore = wCost * costScore + wLatency * latencyScore + wAvailability * availabilityScore
 */
export function selectCandidateByStrategy(
  strategy: RoutingStrategy,
  candidates: readonly EvaluatedCandidate[],
  weights?: Partial<StrategyWeights>
): StrategySelectionResult {
  const { ranked, reason } = rankCandidatesByStrategy(
    strategy,
    candidates,
    weights
  );
  return {
    selected: ranked[0],
    reason,
  };
}

export function rankCandidatesByStrategy(
  strategy: RoutingStrategy,
  candidates: readonly EvaluatedCandidate[],
  weights?: Partial<StrategyWeights>
): StrategyRankingResult {
  if (candidates.length === 0) {
    throw new Error("Cannot select from an empty candidate list.");
  }

  if (strategy === "explicit") {
    return {
      ranked: [...candidates],
      reason: "Explicit provider and model selection",
    };
  }

  if (strategy === "cost_optimized") {
    const sorted = [...candidates].sort((a, b) => {
      if (a.estimatedCost.amount !== b.estimatedCost.amount) {
        return a.estimatedCost.amount - b.estimatedCost.amount;
      }
      if (a.priorityIndex !== b.priorityIndex) {
        return a.priorityIndex - b.priorityIndex;
      }
      if (a.effectiveLatencyMs !== b.effectiveLatencyMs) {
        return a.effectiveLatencyMs - b.effectiveLatencyMs;
      }
      return compareByPriorityAndId(a, b);
    });

    return {
      ranked: sorted,
      reason: "Lowest estimated cost among eligible candidates",
    };
  }

  if (strategy === "latency_optimized") {
    const sorted = [...candidates].sort((a, b) => {
      if (a.effectiveLatencyMs !== b.effectiveLatencyMs) {
        return a.effectiveLatencyMs - b.effectiveLatencyMs;
      }
      if (a.priorityIndex !== b.priorityIndex) {
        return a.priorityIndex - b.priorityIndex;
      }
      if (a.estimatedCost.amount !== b.estimatedCost.amount) {
        return a.estimatedCost.amount - b.estimatedCost.amount;
      }
      return compareByPriorityAndId(a, b);
    });

    return {
      ranked: sorted,
      reason: sorted[0].hasObservedLatency
        ? "Lowest observed average latency among eligible candidates"
        : "Lowest initial latency estimate among eligible candidates",
    };
  }

  if (strategy === "availability_optimized") {
    const sorted = [...candidates].sort((a, b) => {
      if (a.availabilityScore !== b.availabilityScore) {
        return b.availabilityScore - a.availabilityScore;
      }
      if (a.priorityIndex !== b.priorityIndex) {
        return a.priorityIndex - b.priorityIndex;
      }
      if (a.effectiveLatencyMs !== b.effectiveLatencyMs) {
        return a.effectiveLatencyMs - b.effectiveLatencyMs;
      }
      return compareByPriorityAndId(a, b);
    });

    return {
      ranked: sorted,
      reason: "Highest provider availability score among eligible candidates",
    };
  }

  // Balanced routing strategy
  const normalized = normalizeWeights(weights);
  const costs = candidates.map((c) => c.estimatedCost.amount);
  const latencies = candidates.map((c) => c.effectiveLatencyMs);

  const minCost = Math.min(...costs);
  const maxCost = Math.max(...costs);
  const minLatency = Math.min(...latencies);
  const maxLatency = Math.max(...latencies);

  const scored = candidates.map((candidate) => {
    const costScore =
      maxCost === minCost
        ? 1
        : (maxCost - candidate.estimatedCost.amount) / (maxCost - minCost);
    const latencyScore =
      maxLatency === minLatency
        ? 1
        : (maxLatency - candidate.effectiveLatencyMs) /
          (maxLatency - minLatency);
    const availabilityScore = candidate.availabilityScore;

    const totalScore =
      normalized.cost * costScore +
      normalized.latency * latencyScore +
      normalized.availability * availabilityScore;

    return { candidate, totalScore };
  });

  scored.sort((a, b) => {
    if (Math.abs(b.totalScore - a.totalScore) > 1e-9) {
      return b.totalScore - a.totalScore;
    }
    return compareByPriorityAndId(a.candidate, b.candidate);
  });

  return {
    ranked: scored.map((entry) => entry.candidate),
    reason: "Best balanced score across cost, latency, and provider availability",
  };
}
