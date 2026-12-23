import { timingSafeEqual } from "node:crypto";
import type { UserRole } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import { ForbiddenError, UnauthorizedError } from "../../utils/errors.js";
import type { ApiKeyRepository } from "../api-key/api-key.repository.js";
import { hashApiKey, normalizeRoutingStrategy } from "../api-key/api-key.service.js";
import type { TenantRepository } from "../tenant/tenant.repository.js";
import type { UserRepository } from "../user/user.repository.js";
import {
  type AuthContext,
  type AuthenticatedDashboardContext,
  type AuthenticatedGatewayContext,
  type Permission,
  ROLE_PERMISSIONS,
} from "./auth.types.js";
import type { TokenService } from "./token.service.js";

const API_KEY_FORMAT_REGEX = /^mm_(live|dev)_[a-f0-9]{48}$/;

function extractBearerToken(req: Request): string | null {
  const header = req.header("authorization");
  if (!header) {
    return null;
  }

  const [scheme, token] = header.split(" ");
  if (!scheme || scheme.toLowerCase() !== "bearer" || !token) {
    return null;
  }

  return token.trim();
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

export interface ApiKeyAuthMiddlewareOptions {
  enabled: boolean;
  apiKeyRepository: ApiKeyRepository;
  lastUsedIntervalSeconds?: number;
}

export function createApiKeyAuthMiddleware(
  options: ApiKeyAuthMiddlewareOptions
) {
  const intervalMs = (options.lastUsedIntervalSeconds ?? 300) * 1000;

  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    if (!options.enabled) {
      next();
      return;
    }

    const token = extractBearerToken(req);
    if (!token || !API_KEY_FORMAT_REGEX.test(token)) {
      next(new UnauthorizedError("Valid ModelMesh API key required."));
      return;
    }

    try {
      const keyHash = hashApiKey(token);
      const record = await options.apiKeyRepository.findByHashWithTenant(keyHash);

      if (!record || !constantTimeHexEqual(record.keyHash, keyHash)) {
        next(new UnauthorizedError("Invalid API key."));
        return;
      }

      if (record.revokedAt !== null) {
        next(new UnauthorizedError("API key has been revoked."));
        return;
      }

      const now = new Date();
      if (record.expiresAt !== null && record.expiresAt <= now) {
        next(new UnauthorizedError("API key has expired."));
        return;
      }

      if (record.tenant.status !== "ACTIVE") {
        next(new ForbiddenError("Tenant account is not active."));
        return;
      }

      if (
        record.tenant.accountMode &&
        record.mode &&
        record.mode !== record.tenant.accountMode
      ) {
        next(
          new ForbiddenError(
            `API key was created for ${record.mode} mode, but this workspace is currently in ${record.tenant.accountMode} mode.`
          )
        );
        return;
      }

      const authContext: AuthenticatedGatewayContext = {
        authenticationType: "api_key",
        tenantId: record.tenantId,
        apiKeyId: record.id,
        keyPrefix: record.keyPrefix,
        tenantStatus: record.tenant.status,
        ...(record.tenant.accountMode !== undefined
          ? { accountMode: record.tenant.accountMode }
          : {}),
        ...(record.allowedModels !== undefined
          ? { allowedModels: record.allowedModels as AuthenticatedGatewayContext["allowedModels"] }
          : {}),
        defaultRoutingStrategy: normalizeRoutingStrategy(
          record.defaultRoutingStrategy
        ),
      };

      res.locals.auth = authContext;
      res.locals.tenantId = record.tenantId;

      if (
        !record.lastUsedAt ||
        now.getTime() - record.lastUsedAt.getTime() >= intervalMs
      ) {
        void options.apiKeyRepository
          .touchLastUsed(record.id, record.tenantId, now)
          .catch(() => {});
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

export interface DashboardAuthMiddlewareOptions {
  tokenService: TokenService;
  userRepository?: UserRepository;
  tenantRepository?: TenantRepository;
}

export function createDashboardAuthMiddleware(
  options: DashboardAuthMiddlewareOptions
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const token = extractBearerToken(req);
    if (!token) {
      next(new UnauthorizedError("Access token required."));
      return;
    }

    try {
      const claims = await options.tokenService.verifyAccessToken(token);

      if (options.userRepository && options.tenantRepository) {
        const [user, tenant] = await Promise.all([
          options.userRepository.findByIdAndTenant(claims.sub, claims.tid),
          options.tenantRepository.findById(claims.tid),
        ]);

        if (
          !user ||
          !tenant ||
          user.status !== "ACTIVE" ||
          tenant.status !== "ACTIVE"
        ) {
          next(new UnauthorizedError("Account or tenant is not active."));
          return;
        }
      }

      const authContext: AuthenticatedDashboardContext = {
        authenticationType: "jwt",
        userId: claims.sub,
        tenantId: claims.tid,
        role: claims.role,
        tenantStatus: "ACTIVE",
      };

      res.locals.auth = authContext;
      res.locals.tenantId = claims.tid;

      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requirePermission(permission: Permission) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const auth = res.locals.auth as AuthContext | undefined;
    if (!auth) {
      next(new UnauthorizedError("Authentication required."));
      return;
    }

    if (auth.authenticationType !== "jwt") {
      next(new ForbiddenError("Dashboard user authentication required."));
      return;
    }

    const allowed = ROLE_PERMISSIONS[auth.role] ?? [];
    if (!allowed.includes(permission)) {
      next(new ForbiddenError("Insufficient permissions."));
      return;
    }

    next();
  };
}

export function requireRole(...roles: UserRole[]) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const auth = res.locals.auth as AuthContext | undefined;
    if (!auth || auth.authenticationType !== "jwt") {
      next(new UnauthorizedError("Dashboard user authentication required."));
      return;
    }

    if (!roles.includes(auth.role)) {
      next(new ForbiddenError("Insufficient role privileges."));
      return;
    }

    next();
  };
}
