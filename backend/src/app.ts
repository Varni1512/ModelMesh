import express from "express";
import cors from "cors";
import helmet from "helmet";
import { v4 as uuidv4 } from "uuid";
import { env } from "./config/env.js";
import { ChatController } from "./controllers/chat.controller.js";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware.js";
import { CacheService } from "./modules/cache/cache.service.js";
import { DatabaseService } from "./modules/database/database.service.js";
import { ProviderRateLimiter } from "./modules/rate-limit/provider-rate-limiter.js";
import { createRateLimitMiddleware } from "./modules/rate-limit/rate-limit.middleware.js";
import { RateLimiter } from "./modules/rate-limit/rate-limiter.js";
import { RedisManager } from "./modules/redis/redis.manager.js";
import { RequestLogRepository } from "./modules/request-log/request-log.repository.js";
import { RequestLogService } from "./modules/request-log/request-log.service.js";
import { TenantRepository } from "./modules/tenant/tenant.repository.js";
import { UsageRepository } from "./modules/usage/usage.repository.js";
import { UsageService } from "./modules/usage/usage.service.js";
import { createChatRouter } from "./routes/chat.routes.js";
import { createHealthRouter } from "./routes/health.routes.js";
import { ChatService } from "./services/chat.service.js";
import { createDefaultProviderRegistry } from "./services/providers/provider-registry.js";

export interface AppDependencies {
  chatService?: ChatService;
  redisManager?: RedisManager;
  databaseService?: DatabaseService;
  rateLimiter?: RateLimiter;
  cacheService?: CacheService;
  providerRateLimiter?: ProviderRateLimiter;
  usageService?: UsageService;
  requestLogService?: RequestLogService;
  enableClientRateLimit?: boolean;
}

export function createApp(deps: AppDependencies = {}) {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  const redisManager = deps.redisManager ?? new RedisManager();
  const databaseService = deps.databaseService ?? new DatabaseService();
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

  const usageService =
    deps.usageService ?? new UsageService(new UsageRepository(databaseService));
  const requestLogService =
    deps.requestLogService ??
    new RequestLogService(new RequestLogRepository(databaseService));
  const tenantRepository = new TenantRepository(databaseService);

  let cachedDefaultTenantId: string | null = null;
  const resolveDefaultTenantId = async (): Promise<string | null> => {
    if (cachedDefaultTenantId) {
      return cachedDefaultTenantId;
    }
    if (!databaseService.isReady()) {
      return null;
    }
    try {
      const tenant = await tenantRepository.findBySlug("modelmesh-dev");
      if (tenant && tenant.status === "ACTIVE") {
        cachedDefaultTenantId = tenant.id;
        return tenant.id;
      }
      return null;
    } catch {
      return null;
    }
  };

  const chatService =
    deps.chatService ??
    new ChatService(createDefaultProviderRegistry(), {
      cacheService,
      providerRateLimiter,
      usageService,
      defaultTenantIdResolver: resolveDefaultTenantId,
    });

  const chatController = new ChatController(chatService);
  const clientRateLimitMiddleware = createRateLimitMiddleware({
    enabled: deps.enableClientRateLimit ?? env.rateLimit.enabled,
    maxRequests: env.rateLimit.clientMaxRequests,
    windowSeconds: env.rateLimit.clientWindowSeconds,
    rateLimiter,
  });

  app.use((req, res, next) => {
    const requestId = uuidv4();
    res.locals.requestId = requestId;
    const startTime = performance.now();

    res.on("finish", () => {
      if (req.originalUrl.startsWith("/api/v1/chat")) {
        const durationMs = Math.max(
          0,
          Math.round(performance.now() - startTime)
        );
        void requestLogService.recordLogSafely({
          tenantId:
            typeof res.locals.tenantId === "string"
              ? res.locals.tenantId
              : cachedDefaultTenantId,
          requestId,
          method: req.method,
          endpoint: req.baseUrl + req.path,
          statusCode: res.statusCode,
          durationMs,
        });
      }
    });

    next();
  });

  app.use(
    "/api/v1/health",
    createHealthRouter({ redisManager, databaseService })
  );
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
export const defaultDatabaseService = new DatabaseService();
const app = createApp({
  redisManager: defaultRedisManager,
  databaseService: defaultDatabaseService,
});

export default app;
