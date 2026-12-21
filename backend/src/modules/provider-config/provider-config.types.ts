import type {
  CredentialValidationStatus,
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
  encryptionVersion: string | null;
  credentialStatus: CredentialValidationStatus;
  status: ProviderConfigStatus;
  defaultModel: string | null;
  lastValidatedAt: Date | null;
  lastUsedAt: Date | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SafeProviderConfig {
  id: string;
  tenantId: string;
  provider: ProviderType;
  mode: ProviderMode;
  hasCredentials: boolean;
  encryptionVersion: string | null;
  credentialStatus: CredentialValidationStatus;
  status: ProviderConfigStatus;
  defaultModel: string | null;
  lastValidatedAt: Date | null;
  lastUsedAt: Date | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateProviderConfigInput {
  tenantId: string;
  provider: ProviderType;
  mode?: ProviderMode;
  encryptedCredentials?: string | null;
  encryptionVersion?: string | null;
  credentialStatus?: CredentialValidationStatus;
  status?: ProviderConfigStatus;
  defaultModel?: string | null;
}

export interface ResolvedExecutionCredential {
  mode: ProviderMode;
  apiKey: string;
  defaultModel?: string;
  fingerprint: string;
}
