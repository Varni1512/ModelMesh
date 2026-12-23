import type { Request, Response } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import {
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from "../../utils/errors.js";
import type { AuthService } from "./auth.service.js";
import type { AuthenticatedDashboardContext } from "./auth.types.js";

const accountModeBodySchema = z.object({
  mode: z.enum(["BYOK", "MANAGED"]),
});

const REFRESH_COOKIE_NAME = "mm_refresh_token";

function setRefreshCookie(res: Response, refreshToken: string): void {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    sameSite: env.auth.cookieSameSite,
    secure: env.nodeEnv === "production" || env.auth.cookieSameSite === "none",
    path: "/api/v1/auth",
    maxAge: env.auth.jwtRefreshTtlDays * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: env.auth.cookieSameSite,
    secure: env.nodeEnv === "production" || env.auth.cookieSameSite === "none",
    path: "/api/v1/auth",
  });
}

function verifyCookieOrigin(req: Request): void {
  const origin = req.header("origin")?.trim();
  if (!origin) {
    return;
  }

  if (env.corsOrigins.length > 0 && !env.corsOrigins.includes(origin)) {
    throw new ForbiddenError("Cross-origin cookie request rejected.");
  }
}

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  public register = async (req: Request, res: Response): Promise<void> => {
    const result = await this.authService.register(req.body);
    setRefreshCookie(res, result.refreshToken);

    res.status(201).json({
      success: true,
      data: {
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        user: result.user,
        tenant: result.tenant,
      },
    });
  };

  public login = async (req: Request, res: Response): Promise<void> => {
    const result = await this.authService.login(req.body);
    setRefreshCookie(res, result.refreshToken);

    res.status(200).json({
      success: true,
      data: {
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        user: result.user,
        tenant: result.tenant,
      },
    });
  };

  public refresh = async (req: Request, res: Response): Promise<void> => {
    const cookieToken =
      typeof req.cookies?.[REFRESH_COOKIE_NAME] === "string"
        ? req.cookies[REFRESH_COOKIE_NAME]
        : undefined;
    if (cookieToken) {
      verifyCookieOrigin(req);
    }
    const bodyToken =
      typeof req.body?.refreshToken === "string"
        ? req.body.refreshToken
        : undefined;
    const rawToken = cookieToken ?? bodyToken;

    if (!rawToken) {
      throw new UnauthorizedError("Refresh token is required.");
    }

    const result = await this.authService.refresh(rawToken);
    setRefreshCookie(res, result.refreshToken);

    res.status(200).json({
      success: true,
      data: {
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        user: result.user,
        tenant: result.tenant,
      },
    });
  };

  public logout = async (req: Request, res: Response): Promise<void> => {
    const cookieToken =
      typeof req.cookies?.[REFRESH_COOKIE_NAME] === "string"
        ? req.cookies[REFRESH_COOKIE_NAME]
        : undefined;
    if (cookieToken) {
      verifyCookieOrigin(req);
    }
    const bodyToken =
      typeof req.body?.refreshToken === "string"
        ? req.body.refreshToken
        : undefined;

    await this.authService.logout(cookieToken ?? bodyToken);
    clearRefreshCookie(res);

    res.status(200).json({
      success: true,
      message: "Logged out successfully.",
    });
  };

  public me = async (_req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthenticatedDashboardContext | undefined;
    if (!auth || auth.authenticationType !== "jwt") {
      throw new UnauthorizedError("Authentication required.");
    }

    const result = await this.authService.getMeWithTenant(
      auth.userId,
      auth.tenantId
    );

    res.status(200).json({
      success: true,
      data: result,
    });
  };

  public setMode = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthenticatedDashboardContext | undefined;
    if (!auth || auth.authenticationType !== "jwt") {
      throw new UnauthorizedError("Authentication required.");
    }

    const parsed = accountModeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid account mode.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "mode",
          message: i.message,
        }))
      );
    }

    const tenant = await this.authService.setAccountMode({
      tenantId: auth.tenantId,
      actorRole: auth.role,
      mode: parsed.data.mode,
    });

    res.status(200).json({
      success: true,
      data: { tenant },
    });
  };
}
