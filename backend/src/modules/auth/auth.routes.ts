import { createHash } from "node:crypto";
import { type NextFunction, type Request, type Response, Router } from "express";
import { ClientRateLimitError } from "../../utils/errors.js";
import type { RateLimiterInterface } from "../rate-limit/rate-limit.types.js";
import type { AuthController } from "./auth.controller.js";

export interface AuthRouterOptions {
  authController: AuthController;
  dashboardAuthMiddleware: (
    req: Request,
    res: Response,
    next: NextFunction
  ) => Promise<void>;
  rateLimiter?: RateLimiterInterface;
  loginRateLimitMax?: number;
  loginRateLimitWindowSeconds?: number;
}

export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = Router();

  const loginRateLimit = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    if (!options.rateLimiter) {
      next();
      return;
    }

    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "unknown";
    const emailHash = createHash("sha256")
      .update(email)
      .digest("hex")
      .slice(0, 12);
    const ip = req.ip?.trim() || "unknown";
    const key = `rl:login:${ip}:${emailHash}`;

    const result = await options.rateLimiter.consume(
      key,
      options.loginRateLimitMax ?? 5,
      options.loginRateLimitWindowSeconds ?? 60
    );

    res.setHeader("RateLimit-Limit", String(result.limit));
    res.setHeader("RateLimit-Remaining", String(result.remaining));
    res.setHeader("RateLimit-Reset", String(result.resetAfterSeconds));

    if (!result.allowed) {
      next(
        new ClientRateLimitError(
          "Too many login attempts. Please try again later."
        )
      );
      return;
    }

    next();
  };

  router.post("/register", options.authController.register);
  router.post("/login", loginRateLimit, options.authController.login);
  router.post("/refresh", options.authController.refresh);
  router.post("/logout", options.authController.logout);
  router.get(
    "/me",
    options.dashboardAuthMiddleware,
    options.authController.me
  );
  router.put(
    "/mode",
    options.dashboardAuthMiddleware,
    options.authController.setMode
  );

  return router;
}
