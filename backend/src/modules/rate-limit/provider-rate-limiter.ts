import type { ProviderId } from "../../types/llm.types.js";
import { ProviderRateLimitError } from "../../utils/errors.js";
import type {
  RateLimiterInterface,
  RateLimitLogger,
} from "./rate-limit.types.js";

export interface ProviderRateLimiterOptions {
  enabled: boolean;
  windowSeconds: number;
  providerLimits: Record<ProviderId, number>;
  rateLimiter: RateLimiterInterface;
  logger?: RateLimitLogger;
}

/**
 * Enforces per-provider outbound request limits without counting internal retries.
 */
export class ProviderRateLimiter {
  private readonly enabled: boolean;
  private readonly windowSeconds: number;
  private readonly providerLimits: Record<ProviderId, number>;
  private readonly rateLimiter: RateLimiterInterface;
  private readonly logger?: RateLimitLogger;

  constructor(options: ProviderRateLimiterOptions) {
    this.enabled = options.enabled;
    this.windowSeconds = options.windowSeconds;
    this.providerLimits = options.providerLimits;
    this.rateLimiter = options.rateLimiter;
    this.logger = options.logger;
  }

  public async acquire(providerId: ProviderId): Promise<void> {
    if (!this.enabled) {
      return;
    }

    const limit = this.providerLimits[providerId];
    if (!limit || limit <= 0) {
      return;
    }

    const key = `rl:provider:${providerId}`;
    const result = await this.rateLimiter.consume(
      key,
      limit,
      this.windowSeconds
    );

    if (!result.allowed) {
      this.logger?.log({
        timestamp: new Date().toISOString(),
        event: "rate_limit.provider_rejected",
        scope: "provider",
        identifier: providerId,
        limit: result.limit,
        currentCount: result.currentCount,
        source: result.source,
      });

      throw new ProviderRateLimitError(
        providerId,
        result.resetAfterSeconds * 1000
      );
    }

    this.logger?.log({
      timestamp: new Date().toISOString(),
      event: "rate_limit.provider_allowed",
      scope: "provider",
      identifier: providerId,
      limit: result.limit,
      currentCount: result.currentCount,
      source: result.source,
    });
  }
}
