-- AlterTable
ALTER TABLE "api_keys" ADD COLUMN     "mode" "ProviderMode" NOT NULL DEFAULT 'MANAGED';

-- CreateIndex
CREATE INDEX "api_keys_tenantId_mode_idx" ON "api_keys"("tenantId", "mode");

