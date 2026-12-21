import { randomBytes } from "node:crypto";
import dotenv from "dotenv";

dotenv.config();

const parsedPort = Number(process.env.PORT ?? 5001);
if (!Number.isInteger(parsedPort) || parsedPort <= 0 || parsedPort > 65535) {
  throw new Error("Invalid environment variable: PORT");
}

const parsedTimeout = Number(process.env.PROVIDER_TIMEOUT_MS ?? 30000);
const providerTimeoutMs =
  Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 30000;

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

function parsePositiveNumber(
  value: string | undefined,
  fallback: number
): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  return fallback;
}

export const env = {
  port: parsedPort,
  nodeEnv: process.env.NODE_ENV || "development",
  groqApiKey: process.env.GROQ_API_KEY?.trim() || "",
  groqDefaultModel: process.env.GROQ_DEFAULT_MODEL?.trim() || "",
  openaiApiKey: process.env.OPENAI_API_KEY?.trim() || "",
  openaiDefaultModel:
    process.env.OPENAI_DEFAULT_MODEL?.trim() || "gpt-4o-mini",
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
  geminiDefaultModel:
    process.env.GEMINI_DEFAULT_MODEL?.trim() || "gemini-3-flash-preview",
  anthropicApiKey: process.env.ANTHROPIC_API_KEY?.trim() || "",
  anthropicDefaultModel:
    process.env.ANTHROPIC_DEFAULT_MODEL?.trim() || "claude-3-5-haiku-latest",
  providerTimeoutMs,
  execution: {
    maxAttemptsPerProvider: parsePositiveInt(
      process.env.EXECUTION_MAX_ATTEMPTS_PER_PROVIDER,
      3
    ),
    maxFallbackProviders: parsePositiveInt(
      process.env.EXECUTION_MAX_FALLBACK_PROVIDERS,
      2
    ),
    initialRetryDelayMs: parsePositiveInt(
      process.env.EXECUTION_INITIAL_RETRY_DELAY_MS,
      300
    ),
    backoffMultiplier: parsePositiveNumber(
      process.env.EXECUTION_BACKOFF_MULTIPLIER,
      2
    ),
    maxRetryDelayMs: parsePositiveInt(
      process.env.EXECUTION_MAX_RETRY_DELAY_MS,
      3000
    ),
    jitterEnabled: parseBoolean(process.env.EXECUTION_JITTER_ENABLED, true),
    maxExecutionDeadlineMs: parsePositiveInt(
      process.env.EXECUTION_DEADLINE_MS,
      15000
    ),
    maxRetryAfterMs: parsePositiveInt(
      process.env.EXECUTION_MAX_RETRY_AFTER_MS,
      5000
    ),
    circuitFailureThreshold: parsePositiveInt(
      process.env.CIRCUIT_BREAKER_FAILURE_THRESHOLD,
      3
    ),
    circuitOpenDurationMs: parsePositiveInt(
      process.env.CIRCUIT_BREAKER_OPEN_DURATION_MS,
      30000
    ),
    circuitHalfOpenMaxProbes: parsePositiveInt(
      process.env.CIRCUIT_BREAKER_HALF_OPEN_PROBES,
      1
    ),
  },
  redis: {
    url: process.env.REDIS_URL?.trim() || "redis://localhost:6379",
    enabled: parseBoolean(process.env.REDIS_ENABLED, true),
    connectTimeoutMs: parsePositiveInt(process.env.REDIS_CONNECT_TIMEOUT, 5000),
  },
  rateLimit: {
    enabled: parseBoolean(process.env.RATE_LIMIT_ENABLED, true),
    clientMaxRequests: parsePositiveInt(process.env.CLIENT_RATE_LIMIT_MAX, 60),
    clientWindowSeconds: parsePositiveInt(
      process.env.CLIENT_RATE_LIMIT_WINDOW_SECONDS,
      60
    ),
    providerWindowSeconds: parsePositiveInt(
      process.env.PROVIDER_RATE_LIMIT_WINDOW_SECONDS,
      60
    ),
    providerLimits: {
      groq: parsePositiveInt(process.env.PROVIDER_RATE_LIMIT_GROQ, 120),
      openai: parsePositiveInt(process.env.PROVIDER_RATE_LIMIT_OPENAI, 120),
      gemini: parsePositiveInt(process.env.PROVIDER_RATE_LIMIT_GEMINI, 120),
      anthropic: parsePositiveInt(
        process.env.PROVIDER_RATE_LIMIT_ANTHROPIC,
        120
      ),
    },
  },
  cache: {
    enabled: parseBoolean(process.env.CACHE_ENABLED, true),
    ttlSeconds: parsePositiveInt(process.env.CACHE_TTL_SECONDS, 300),
    keyVersion: process.env.CACHE_KEY_VERSION?.trim() || "v1",
  },
  database: {
    url:
      process.env.DATABASE_URL?.trim() ||
      "postgresql://modelmesh:modelmesh_dev@localhost:5432/modelmesh",
    poolSize: parsePositiveInt(process.env.DATABASE_POOL_SIZE, 10),
    connectTimeoutMs: parsePositiveInt(
      process.env.DATABASE_CONNECT_TIMEOUT,
      5000
    ),
    enabled: parseBoolean(process.env.DATABASE_ENABLED, true),
  },
  auth: (() => {
    const enabled = parseBoolean(process.env.AUTH_ENABLED, true);
    const nodeEnv = process.env.NODE_ENV || "development";
    const rawSecret = process.env.JWT_ACCESS_SECRET?.trim() || "";

    if (enabled && nodeEnv === "production" && rawSecret.length < 32) {
      throw new Error(
        "JWT_ACCESS_SECRET must be at least 32 characters in production when AUTH_ENABLED=true."
      );
    }

    const jwtAccessSecret =
      rawSecret || randomBytes(32).toString("hex");

    return {
      enabled,
      jwtAccessSecret,
      jwtAccessTtl: process.env.JWT_ACCESS_TTL?.trim() || "15m",
      jwtRefreshTtlDays: parsePositiveInt(
        process.env.JWT_REFRESH_TTL_DAYS,
        30
      ),
      jwtIssuer: process.env.JWT_ISSUER?.trim() || "modelmesh",
      jwtAudience: process.env.JWT_AUDIENCE?.trim() || "modelmesh-api",
      argon2MemoryCost: parsePositiveInt(
        process.env.ARGON2_MEMORY_COST,
        65536
      ),
      argon2TimeCost: parsePositiveInt(process.env.ARGON2_TIME_COST, 3),
      loginRateLimitMax: parsePositiveInt(
        process.env.LOGIN_RATE_LIMIT_MAX,
        5
      ),
      loginRateLimitWindowSeconds: parsePositiveInt(
        process.env.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
        60
      ),
      apiKeyLastUsedIntervalSeconds: parsePositiveInt(
        process.env.API_KEY_LAST_USED_UPDATE_INTERVAL_SECONDS,
        300
      ),
    };
  })(),
  corsOrigins:
    process.env.CORS_ORIGINS?.split(",")
      .map((s) => s.trim())
      .filter(Boolean) || [],
  encryption: (() => {
    const nodeEnv = process.env.NODE_ENV || "development";
    const keyVersion =
      process.env.CREDENTIALS_ENCRYPTION_KEY_VERSION?.trim() || "v1";
    const rawKey = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim() || "";

    if (nodeEnv === "production" && rawKey.length === 0) {
      throw new Error(
        "CREDENTIALS_ENCRYPTION_KEY is required in production for BYOK credential encryption."
      );
    }

    let legacyKeys: Record<string, string> = {};
    const rawLegacy = process.env.CREDENTIALS_ENCRYPTION_LEGACY_KEYS?.trim();
    if (rawLegacy) {
      try {
        legacyKeys = JSON.parse(rawLegacy) as Record<string, string>;
      } catch {
        throw new Error(
          "CREDENTIALS_ENCRYPTION_LEGACY_KEYS must be valid JSON mapping version -> key."
        );
      }
    }

    return {
      keyVersion,
      masterKey: rawKey || randomBytes(32).toString("hex"),
      hasExplicitMasterKey: rawKey.length > 0,
      legacyKeys,
    };
  })(),
  billing: {
    mode: "FREE_BETA" as const,
    monetizationEnabled: false,
    dailyManagedRequestCap: parseNonNegativeInt(
      process.env.FREE_BETA_DAILY_MANAGED_CAP,
      1000
    ),
    monthlyManagedRequestCap: parseNonNegativeInt(
      process.env.FREE_BETA_MONTHLY_MANAGED_CAP,
      20000
    ),
  },
};
