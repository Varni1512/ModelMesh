import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { v4 as uuidv4 } from "uuid";
import { env } from "./config/env.js";
import { isProviderConfigured } from "./config/providers.js";
import { ChatController } from "./controllers/chat.controller.js";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware.js";
import { ApiKeyController } from "./modules/api-key/api-key.controller.js";
import { ApiKeyRepository } from "./modules/api-key/api-key.repository.js";
import { createApiKeyRouter } from "./modules/api-key/api-key.routes.js";
import { ApiKeyService } from "./modules/api-key/api-key.service.js";
import { AuthController } from "./modules/auth/auth.controller.js";
import {
  createApiKeyAuthMiddleware,
  createDashboardAuthMiddleware,
} from "./modules/auth/auth.middleware.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { PasswordService } from "./modules/auth/password.service.js";
import { RefreshTokenRepository } from "./modules/auth/refresh-token.repository.js";
import { TokenService } from "./modules/auth/token.service.js";
import { BillingController } from "./modules/billing/billing.controller.js";
import { createBillingRouter } from "./modules/billing/billing.routes.js";
import { PlanRepository } from "./modules/billing/plan.repository.js";
import { PricingRepository } from "./modules/billing/pricing.repository.js";
import { PricingService } from "./modules/billing/pricing.service.js";
import { SubscriptionService } from "./modules/billing/subscription.service.js";
import { CacheService } from "./modules/cache/cache.service.js";
import { CredentialEncryptionService } from "./modules/crypto/credential-encryption.service.js";
import { DatabaseService } from "./modules/database/database.service.js";
import { ModelDiscoveryService } from "./modules/discovery/model-discovery.service.js";
import { ProviderConfigController } from "./modules/provider-config/provider-config.controller.js";
import { ProviderConfigRepository } from "./modules/provider-config/provider-config.repository.js";
import { createProviderConfigRouter } from "./modules/provider-config/provider-config.routes.js";
import { ProviderConfigService } from "./modules/provider-config/provider-config.service.js";
import { ProviderCredentialValidator } from "./modules/provider-config/provider-credential.validator.js";
import { TenantProviderClientCache } from "./modules/provider-config/tenant-provider-cache.js";
import { ProviderRateLimiter } from "./modules/rate-limit/provider-rate-limiter.js";
import {
  createPreAuthRateLimitMiddleware,
  createRateLimitMiddleware,
} from "./modules/rate-limit/rate-limit.middleware.js";
import { RateLimiter } from "./modules/rate-limit/rate-limiter.js";
import { RedisManager } from "./modules/redis/redis.manager.js";
import { RequestLogRepository } from "./modules/request-log/request-log.repository.js";
import { RequestLogService } from "./modules/request-log/request-log.service.js";
import { TenantRepository } from "./modules/tenant/tenant.repository.js";
import { ManagedQuotaService } from "./modules/usage/managed-quota.service.js";
import { UsageRepository } from "./modules/usage/usage.repository.js";
import { UsageService } from "./modules/usage/usage.service.js";
import { UserRepository } from "./modules/user/user.repository.js";
import { createChatRouter } from "./routes/chat.routes.js";
import { createHealthRouter } from "./routes/health.routes.js";
import { ChatService } from "./services/chat.service.js";
import { ProviderFactory } from "./services/providers/provider-factory.js";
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
  apiKeyRepository?: ApiKeyRepository;
  apiKeyService?: ApiKeyService;
  userRepository?: UserRepository;
  tenantRepository?: TenantRepository;
  providerConfigService?: ProviderConfigService;
  authService?: AuthService;
  tokenService?: TokenService;
  enableClientRateLimit?: boolean;
  enableApiKeyAuth?: boolean;
}

export function createApp(deps: AppDependencies = {}) {
  const app = express();

  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      frameguard: { action: "deny" },
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      hsts:
        env.nodeEnv === "production"
          ? { maxAge: 31536000, includeSubDomains: true }
          : false,
    })
  );
  app.use((_req, res, next) => {
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()"
    );
    next();
  });

  const allowedOrigins =
    env.corsOrigins.length > 0
      ? env.corsOrigins
      : env.nodeEnv === "production"
      ? []
      : ["http://localhost:5173", "http://127.0.0.1:5173"];

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(
    express.json({
      limit: "1mb",
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  app.use(cookieParser());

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

  const usageRepository = new UsageRepository(databaseService);
  const usageService =
    deps.usageService ?? new UsageService(usageRepository);
  const managedQuotaService = new ManagedQuotaService({
    redisManager,
    usageRepository,
  });
  const requestLogService =
    deps.requestLogService ??
    new RequestLogService(new RequestLogRepository(databaseService));

  const tenantRepository =
    deps.tenantRepository ?? new TenantRepository(databaseService);
  const userRepository =
    deps.userRepository ?? new UserRepository(databaseService);
  const apiKeyRepository =
    deps.apiKeyRepository ?? new ApiKeyRepository(databaseService);
  const apiKeyService =
    deps.apiKeyService ?? new ApiKeyService(apiKeyRepository);
  const refreshTokenRepository = new RefreshTokenRepository(databaseService);
  const passwordService = new PasswordService();
  const tokenService = deps.tokenService ?? new TokenService();
  const encryptionService = new CredentialEncryptionService();
  const tenantClientCache = new TenantProviderClientCache();

  const providerConfigService =
    deps.providerConfigService ??
    new ProviderConfigService(new ProviderConfigRepository(databaseService), {
      encryptionService,
      validator: new ProviderCredentialValidator(),
      clientCache: tenantClientCache,
      managedKeyResolver: (providerId) => {
        if (!isProviderConfigured(providerId)) {
          return null;
        }
        switch (providerId) {
          case "groq":
            return {
              apiKey: env.groqApiKey,
              defaultModel: env.groqDefaultModel,
            };
          case "openai":
            return {
              apiKey: env.openaiApiKey,
              defaultModel: env.openaiDefaultModel,
            };
          case "gemini":
            return {
              apiKey: env.geminiApiKey,
              defaultModel: env.geminiDefaultModel,
            };
          case "anthropic":
            return {
              apiKey: env.anthropicApiKey,
              defaultModel: env.anthropicDefaultModel,
            };
        }
      },
    });

  const authService =
    deps.authService ??
    new AuthService({
      databaseService,
      tenantRepository,
      userRepository,
      refreshTokenRepository,
      passwordService,
      tokenService,
    });

  const pricingRepository = new PricingRepository(databaseService);
  const pricingService = new PricingService(pricingRepository);
  const planRepository = new PlanRepository(databaseService);
  const subscriptionService = new SubscriptionService(planRepository);

  const providerRegistry = createDefaultProviderRegistry();
  const providerFactory = new ProviderFactory();
  const modelDiscoveryService = new ModelDiscoveryService({
    databaseService,
    redisManager,
    providerRegistry,
    providerFactory,
    providerConfigService,
  });
  providerConfigService.setDiscoveryService(modelDiscoveryService);

  const chatService =
    deps.chatService ??
    new ChatService(providerRegistry, {
      cacheService,
      providerRateLimiter,
      usageService,
      providerConfigService,
      tenantClientCache,
      pricingService,
      managedQuotaService,
      modelDiscoveryService,
      providerFactory,
      freeBetaCaps: {
        dailyManagedRequestCap: env.billing.dailyManagedRequestCap,
        monthlyManagedRequestCap: env.billing.monthlyManagedRequestCap,
      },
    });

  const chatController = new ChatController(chatService);
  const authController = new AuthController(authService);
  const apiKeyController = new ApiKeyController(apiKeyService, tenantRepository);
  const providerConfigController = new ProviderConfigController(
    providerConfigService,
    tenantRepository,
    modelDiscoveryService
  );
  const billingController = new BillingController(
    pricingService,
    subscriptionService,
    usageService,
    managedQuotaService,
    tenantRepository
  );

  const apiKeyAuthMiddleware = createApiKeyAuthMiddleware({
    enabled: deps.enableApiKeyAuth ?? env.auth.enabled,
    apiKeyRepository,
    lastUsedIntervalSeconds: env.auth.apiKeyLastUsedIntervalSeconds,
  });

  const dashboardAuthMiddleware = createDashboardAuthMiddleware({
    tokenService,
    userRepository,
    tenantRepository,
  });

  const preAuthRateLimitMiddleware = createPreAuthRateLimitMiddleware({
    enabled:
      (deps.enableClientRateLimit ?? env.rateLimit.enabled) &&
      (deps.enableApiKeyAuth ?? env.auth.enabled),
    maxRequests: env.rateLimit.clientMaxRequests * 3,
    windowSeconds: env.rateLimit.clientWindowSeconds,
    rateLimiter,
  });

  const clientRateLimitMiddleware = createRateLimitMiddleware({
    enabled: deps.enableClientRateLimit ?? env.rateLimit.enabled,
    maxRequests: env.rateLimit.clientMaxRequests,
    windowSeconds: env.rateLimit.clientWindowSeconds,
    rateLimiter,
  });

  app.use((req, res, next) => {
    const requestId = uuidv4();
    res.locals.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);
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
              : null,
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
    "/api/v1/auth",
    createAuthRouter({
      authController,
      dashboardAuthMiddleware,
      rateLimiter,
      loginRateLimitMax: env.auth.loginRateLimitMax,
      loginRateLimitWindowSeconds: env.auth.loginRateLimitWindowSeconds,
    })
  );
  app.use(
    "/api/v1/keys",
    createApiKeyRouter({
      apiKeyController,
      dashboardAuthMiddleware,
    })
  );
  app.use(
    "/api/v1/providers",
    createProviderConfigRouter({
      providerConfigController,
      dashboardAuthMiddleware,
    })
  );
  app.use(
    "/api/v1/billing",
    createBillingRouter({
      billingController,
      dashboardAuthMiddleware,
    })
  );
  app.use(
    "/api/v1/chat",
    preAuthRateLimitMiddleware,
    apiKeyAuthMiddleware,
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
