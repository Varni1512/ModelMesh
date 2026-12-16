import type { RoutingDecision } from "../../services/routing/routing.types.js";

/**
 * Manages fallback candidate selection while preventing duplicate provider:model attempts
 * and enforcing the configured maximum fallback count.
 */
export class FallbackManager {
  private readonly attemptedKeys = new Set<string>();
  private readonly maxTotalTargets: number;

  constructor(
    private readonly candidates: readonly RoutingDecision[],
    maxFallbackProviders: number
  ) {
    this.maxTotalTargets = 1 + Math.max(0, maxFallbackProviders);
  }

  private static makeKey(decision: RoutingDecision): string {
    return `${decision.provider}:${decision.model}`;
  }

  public getNextCandidate(
    isProviderAvailable: (providerId: string) => boolean
  ): RoutingDecision | undefined {
    if (this.attemptedKeys.size >= this.maxTotalTargets) {
      return undefined;
    }

    for (const candidate of this.candidates) {
      const key = FallbackManager.makeKey(candidate);
      if (this.attemptedKeys.has(key)) {
        continue;
      }

      if (!isProviderAvailable(candidate.provider)) {
        continue;
      }

      this.attemptedKeys.add(key);
      return candidate;
    }

    return undefined;
  }

  public hasAttempted(decision: RoutingDecision): boolean {
    return this.attemptedKeys.has(FallbackManager.makeKey(decision));
  }
}
