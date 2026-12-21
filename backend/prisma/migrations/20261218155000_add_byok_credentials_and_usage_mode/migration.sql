-- CreateEnum
CREATE TYPE "CredentialValidationStatus" AS ENUM ('NOT_CONFIGURED', 'PENDING_VALIDATION', 'VALID', 'INVALID', 'QUOTA_EXHAUSTED', 'TEMPORARILY_UNAVAILABLE', 'DISABLED');

-- AlterTable
ALTER TABLE "provider_configurations" ADD COLUMN     "credentialStatus" "CredentialValidationStatus" NOT NULL DEFAULT 'NOT_CONFIGURED',
ADD COLUMN     "encryptionVersion" VARCHAR(16),
ADD COLUMN     "lastErrorCode" VARCHAR(64),
ADD COLUMN     "lastErrorMessage" VARCHAR(255),
ADD COLUMN     "lastUsedAt" TIMESTAMPTZ,
ADD COLUMN     "lastValidatedAt" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "usage_records" ADD COLUMN     "executionMode" "ProviderMode" NOT NULL DEFAULT 'MANAGED';

