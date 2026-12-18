import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { ClientRateLimitError } from "../../utils/errors.js";
import type {
  RateLimiterInterface,
  RateLimitLogger,
} from "./rate-limit.types.js";

export interface ClientRateLimitMiddlewareOptions {
  enabled: boolean;
  maxRequests: number;
  windowSeconds: number;
  rateLimiter: RateLimiterInterface;
  logger?: RateLimitLogger;
}

/**
 * Derives a safe, non-secret client identifier for rate limiting and cache isolation.
 * Hashes raw API keys / bearer tokens so credentials are never stored or logged.
 */
export function resolveClientIdentity(req: Request): string {
  const explicitClientId = req.header("x-client-id")?.trim();
  if (explicitClientId) {
    return `client:${explicitClientId.slice(0, 64)}`;
  }

  const apiKeyHeader = req.header("x-api-key")?.trim();
  if (apiKeyHeader) {
    const hash = createHash("sha256")
      .update(apiKeyHeader)
      .digest("hex")
      .slice(0, 16);
    return `key:${hash}`;
  }

  const authHeader = req.header("authorization")?.trim();
  if (authHeader) {
    const hash = createHash("sha256")
      .update(authHeader)
      .digest("hex")
      .slice(0, 16);
    return `auth:${hash}`;
  }

  const ip = req.ip?.trim();
  if (ip) {
    return `ip:${ip}`;
  }

  return "dev:anonymous";
}

export function createRateLimitMiddleware(
  options: ClientRateLimitMiddlewareOptions
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const clientId = resolveClientIdentity(req);
    res.locals.clientId = clientId;

    if (!options.enabled) {
      next();
      return;
    }

    const key = `rl:client:${clientId}`;
    const result = await options.rateLimiter.consume(
      key,
      options.maxRequests,
      options.windowSeconds
    );

    res.setHeader("RateLimit-Limit", String(result.limit));
    res.setHeader("RateLimit-Remaining", String(result.remaining));
    res.setHeader("RateLimit-Reset", String(result.resetAfterSeconds));

    if (!result.allowed) {
      options.logger?.log({
        timestamp: new Date().toISOString(),
        event: "rate_limit.rejected",
        scope: "client",
        identifier: clientId,
        limit: result.limit,
        currentCount: result.currentCount,
        source: result.source,
      });

      next(new ClientRateLimitError());
      return;
    }

    next();
  };
}
