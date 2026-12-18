import type { ProviderType, UsageStatus } from "@prisma/client";
import type { Decimal } from "@prisma/client/runtime/library";

export interface UsageRecordEntry {
  id: string;
  tenantId: string;
  apiKeyId: string | null;
  provider: ProviderType;
  model: string;
  routingStrategy: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCost: Decimal;
  latencyMs: number;
  cacheHit: boolean;
  fallbackUsed: boolean;
  attemptCount: number;
  status: UsageStatus;
  errorCode: string | null;
  requestId: string;
  createdAt: Date;
}

export interface RecordUsageInput {
  tenantId: string;
  apiKeyId?: string | null;
  provider: ProviderType;
  model: string;
  routingStrategy: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCost: string | Decimal;
  latencyMs: number;
  cacheHit?: boolean;
  fallbackUsed?: boolean;
  attemptCount?: number;
  status: UsageStatus;
  errorCode?: string | null;
  requestId: string;
}

export interface UsageFilterOptions {
  provider?: ProviderType;
  model?: string;
  startDate?: Date;
  endDate?: Date;
  limit?: number;
}

export interface UsageSummary {
  tenantId: string;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  cacheHits: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalEstimatedCost: string;
}
