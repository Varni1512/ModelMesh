-- AlterTable
ALTER TABLE "api_keys" ADD COLUMN     "allowedModels" JSONB;

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "accountMode" "ProviderMode";

