import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { ClientRateLimitError } from "../../utils/errors.js";
import type { AuthContext } from "../auth/auth.types.js";
import type {
  RateLimiterInterface,
  RateLimitLogger,
} from "./rate-limit.types.js";

export interface ClientRateLimitMiddlewareOptions {
  enabled: boolean;
  maxRequests: number;
  windowSeconds: number;
  tenantMaxRequests?: number;
  rateLimiter: RateLimiterInterface;
  logger?: RateLimitLogger;
}

export interface PreAuthRateLimitMiddlewareOptions {
  enabled: boolean;
  maxRequests: number;
  windowSeconds: number;
  rateLimiter: RateLimiterInterface;
}

/**
 * Derives rate-limit identity from authenticated context first.
 * Never trusts x-client-id when an authenticated tenant/API-key context is present.
 */
export function resolveClientIdentity(req: Request, res?: Response): string {
  const auth = res?.locals?.auth as AuthContext | undefined;
  if (auth) {
    if (auth.authenticationType === "api_key") {
      return `tenant:${auth.tenantId}:key:${auth.apiKeyId}`;
    }
    return `tenant:${auth.tenantId}:user:${auth.userId}`;
  }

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

  const ip = req.ip?.trim();
  if (ip) {
    return `ip:${ip}`;
  }

  return "unauthenticated";
}

/**
 * Protects API-key authentication from brute-force / DB-flooding attacks by
 * rate-limiting by client IP before PostgreSQL lookup.
 */
export function createPreAuthRateLimitMiddleware(
  options: PreAuthRateLimitMiddlewareOptions
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    if (!options.enabled) {
      next();
      return;
    }

    const ip = req.ip?.trim() || "unknown";
    const key = `rl:auth:ip:${ip}`;
    const result = await options.rateLimiter.consume(
      key,
      options.maxRequests,
      options.windowSeconds
    );

    if (!result.allowed) {
      res.setHeader("RateLimit-Limit", String(result.limit));
      res.setHeader("RateLimit-Remaining", "0");
      res.setHeader("RateLimit-Reset", String(result.resetAfterSeconds));
      next(new ClientRateLimitError("Too many authentication attempts."));
      return;
    }

    next();
  };
}

export function createRateLimitMiddleware(
  options: ClientRateLimitMiddlewareOptions
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const auth = res.locals.auth as AuthContext | undefined;
    const clientId = resolveClientIdentity(req, res);
    res.locals.clientId = clientId;

    if (!options.enabled) {
      next();
      return;
    }

    if (auth?.authenticationType === "api_key") {
      const tenantLimit = options.tenantMaxRequests ?? options.maxRequests * 2;
      const [keyResult, tenantResult] = await Promise.all([
        options.rateLimiter.consume(
          `rl:apikey:${auth.apiKeyId}`,
          options.maxRequests,
          options.windowSeconds
        ),
        options.rateLimiter.consume(
          `rl:tenant:${auth.tenantId}`,
          tenantLimit,
          options.windowSeconds
        ),
      ]);

      const effective = !tenantResult.allowed ? tenantResult : keyResult;
      res.setHeader("RateLimit-Limit", String(effective.limit));
      res.setHeader("RateLimit-Remaining", String(effective.remaining));
      res.setHeader("RateLimit-Reset", String(effective.resetAfterSeconds));

      if (!effective.allowed) {
        options.logger?.log({
          timestamp: new Date().toISOString(),
          event: "rate_limit.rejected",
          scope: "client",
          identifier: clientId,
          limit: effective.limit,
          currentCount: effective.currentCount,
          source: effective.source,
        });

        next(new ClientRateLimitError());
        return;
      }

      next();
      return;
    }

    const result = await options.rateLimiter.consume(
      `rl:client:${clientId}`,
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
