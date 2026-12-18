import type {
  ProviderConfigStatus,
  ProviderMode,
  ProviderType,
} from "@prisma/client";

export interface ProviderConfigRecord {
  id: string;
  tenantId: string;
  provider: ProviderType;
  mode: ProviderMode;
  encryptedCredentials: string | null;
  status: ProviderConfigStatus;
  defaultModel: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SafeProviderConfig {
  id: string;
  tenantId: string;
  provider: ProviderType;
  mode: ProviderMode;
  hasCredentials: boolean;
  status: ProviderConfigStatus;
  defaultModel: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateProviderConfigInput {
  tenantId: string;
  provider: ProviderType;
  mode?: ProviderMode;
  encryptedCredentials?: string | null;
  status?: ProviderConfigStatus;
  defaultModel?: string | null;
}
