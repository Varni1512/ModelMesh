-- AlterTable
ALTER TABLE "api_keys" ADD COLUMN     "defaultRoutingStrategy" VARCHAR(48) NOT NULL DEFAULT 'balanced';

