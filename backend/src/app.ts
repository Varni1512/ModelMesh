import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
import { ChatController } from "./controllers/chat.controller.js";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware.js";
import { CacheService } from "./modules/cache/cache.service.js";
import { ProviderRateLimiter } from "./modules/rate-limit/provider-rate-limiter.js";
import { createRateLimitMiddleware } from "./modules/rate-limit/rate-limit.middleware.js";
import { RateLimiter } from "./modules/rate-limit/rate-limiter.js";
import { RedisManager } from "./modules/redis/redis.manager.js";
import { createChatRouter } from "./routes/chat.routes.js";
import { createHealthRouter } from "./routes/health.routes.js";
import { ChatService } from "./services/chat.service.js";
import { createDefaultProviderRegistry } from "./services/providers/provider-registry.js";

export interface AppDependencies {
  chatService?: ChatService;
  redisManager?: RedisManager;
  rateLimiter?: RateLimiter;
  cacheService?: CacheService;
  providerRateLimiter?: ProviderRateLimiter;
  enableClientRateLimit?: boolean;
}

export function createApp(deps: AppDependencies = {}) {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  const redisManager = deps.redisManager ?? new RedisManager();
  const rateLimiter = deps.rateLimiter ?? new RateLimiter({ redisManager });

  const cacheService =
    deps.cacheService ??
    new CacheService({
      redisManager,
      config: env.cache,
    });

  const providerRateLimiter =
    deps.providerRateLimiter ??
    new ProviderRateLimiter({
      enabled: env.rateLimit.enabled,
      windowSeconds: env.rateLimit.providerWindowSeconds,
      providerLimits: env.rateLimit.providerLimits,
      rateLimiter,
    });

  const chatService =
    deps.chatService ??
    new ChatService(createDefaultProviderRegistry(), {
      cacheService,
      providerRateLimiter,
    });

  const chatController = new ChatController(chatService);
  const clientRateLimitMiddleware = createRateLimitMiddleware({
    enabled: deps.enableClientRateLimit ?? env.rateLimit.enabled,
    maxRequests: env.rateLimit.clientMaxRequests,
    windowSeconds: env.rateLimit.clientWindowSeconds,
    rateLimiter,
  });

  app.use("/api/v1/health", createHealthRouter(redisManager));
  app.use(
    "/api/v1/chat",
    clientRateLimitMiddleware,
    createChatRouter(chatController)
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const defaultRedisManager = new RedisManager();
const app = createApp({ redisManager: defaultRedisManager });

export default app;
