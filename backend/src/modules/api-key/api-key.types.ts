export interface ApiKeyRecord {
  id: string;
  tenantId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface ApiKeyMetadata {
  id: string;
  tenantId: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface CreateApiKeyInput {
  tenantId: string;
  name: string;
  environment?: "live" | "dev";
  expiresAt?: Date | null;
}

export interface CreateApiKeyResult {
  apiKey: ApiKeyMetadata;
  /** Shown once upon creation; never persisted in plaintext. */
  plaintextKey: string;
}
