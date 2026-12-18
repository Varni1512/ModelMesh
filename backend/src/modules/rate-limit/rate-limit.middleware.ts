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
  rateLimiter: RateLimiterInterface;
  logger?: RateLimitLogger;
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

    const key =
      auth?.authenticationType === "api_key"
        ? `rl:tenant:${auth.tenantId}:key:${auth.apiKeyId}`
        : `rl:client:${clientId}`;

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
