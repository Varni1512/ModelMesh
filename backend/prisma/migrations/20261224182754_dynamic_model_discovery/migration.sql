-- CreateEnum
CREATE TYPE "ModelAvailabilityStatus" AS ENUM ('AVAILABLE', 'RATE_LIMITED', 'QUOTA_EXHAUSTED', 'UNAVAILABLE', 'DEPRECATED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "FreeTierStatus" AS ENUM ('CONFIRMED', 'NOT_CONFIRMED', 'PAID', 'UNKNOWN');

-- CreateTable
CREATE TABLE "discovered_models" (
    "id" UUID NOT NULL,
    "scopeKey" VARCHAR(128) NOT NULL,
    "tenantId" UUID,
    "mode" "ProviderMode" NOT NULL,
    "provider" "ProviderType" NOT NULL,
    "modelId" VARCHAR(128) NOT NULL,
    "displayName" VARCHAR(160) NOT NULL,
    "capabilities" JSONB NOT NULL,
    "inputModalities" JSONB,
    "outputModalities" JSONB,
    "contextWindow" INTEGER NOT NULL DEFAULT 32768,
    "maxOutputTokens" INTEGER NOT NULL DEFAULT 4096,
    "supportsStreaming" BOOLEAN NOT NULL DEFAULT true,
    "supportsToolCalling" BOOLEAN NOT NULL DEFAULT false,
    "lifecycleStatus" VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    "availabilityStatus" "ModelAvailabilityStatus" NOT NULL DEFAULT 'UNKNOWN',
    "freeTierStatus" "FreeTierStatus" NOT NULL DEFAULT 'UNKNOWN',
    "inputPricePerMillion" DOUBLE PRECISION,
    "outputPricePerMillion" DOUBLE PRECISION,
    "disabled" BOOLEAN NOT NULL DEFAULT false,
    "preferenceScore" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" VARCHAR(64),
    "lastErrorMessage" VARCHAR(255),
    "discoveredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cooldownUntil" TIMESTAMPTZ,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "discovered_models_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discovery_sync_states" (
    "id" UUID NOT NULL,
    "scopeKey" VARCHAR(128) NOT NULL,
    "provider" "ProviderType" NOT NULL,
    "lastAttemptAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSuccessAt" TIMESTAMPTZ,
    "freshnessStatus" VARCHAR(32) NOT NULL DEFAULT 'FRESH',
    "modelCount" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" VARCHAR(64),
    "lastErrorMessage" VARCHAR(255),

    CONSTRAINT "discovery_sync_states_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "discovered_models_scopeKey_provider_idx" ON "discovered_models"("scopeKey", "provider");

-- CreateIndex
CREATE INDEX "discovered_models_tenantId_mode_idx" ON "discovered_models"("tenantId", "mode");

-- CreateIndex
CREATE UNIQUE INDEX "discovered_models_scopeKey_provider_modelId_key" ON "discovered_models"("scopeKey", "provider", "modelId");

-- CreateIndex
CREATE UNIQUE INDEX "discovery_sync_states_scopeKey_provider_key" ON "discovery_sync_states"("scopeKey", "provider");

