import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { NotFoundError, ValidationError } from "../../utils/errors.js";
import type { ApiKeyRepository } from "./api-key.repository.js";
import type {
  ApiKeyMetadata,
  ApiKeyRecord,
  CreateApiKeyInput,
  CreateApiKeyResult,
} from "./api-key.types.js";

const createApiKeySchema = z.object({
  tenantId: z.string().uuid("Invalid tenant ID."),
  name: z.string().trim().min(1, "API key name is required.").max(120),
  environment: z.enum(["live", "dev"]).optional(),
  expiresAt: z.date().nullable().optional(),
});

const updateApiKeyNameSchema = z.object({
  name: z.string().trim().min(1, "API key name is required.").max(120),
});

export function hashApiKey(plaintextKey: string): string {
  return createHash("sha256").update(plaintextKey).digest("hex");
}

export function toApiKeyMetadata(record: ApiKeyRecord): ApiKeyMetadata {
  return {
    id: record.id,
    tenantId: record.tenantId,
    name: record.name,
    keyPrefix: record.keyPrefix,
    lastUsedAt: record.lastUsedAt,
    expiresAt: record.expiresAt,
    revokedAt: record.revokedAt,
    createdAt: record.createdAt,
  };
}

export class ApiKeyService {
  constructor(private readonly apiKeyRepository: ApiKeyRepository) {}

  private generateKeyMaterial(environment: "live" | "dev" = "live"): {
    plaintextKey: string;
    keyPrefix: string;
    keyHash: string;
  } {
    const secret = randomBytes(24).toString("hex");
    const plaintextKey = `mm_${environment}_${secret}`;
    const keyPrefix = plaintextKey.slice(0, 12);
    const keyHash = hashApiKey(plaintextKey);
    return { plaintextKey, keyPrefix, keyHash };
  }

  public async createApiKey(
    input: CreateApiKeyInput
  ): Promise<CreateApiKeyResult> {
    const parsed = createApiKeySchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid API key payload.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "body",
          message: i.message,
        }))
      );
    }

    const { plaintextKey, keyPrefix, keyHash } = this.generateKeyMaterial(
      parsed.data.environment ?? "live"
    );

    const record = await this.apiKeyRepository.create({
      tenantId: parsed.data.tenantId,
      name: parsed.data.name,
      keyPrefix,
      keyHash,
      expiresAt: parsed.data.expiresAt ?? null,
    });

    return {
      apiKey: toApiKeyMetadata(record),
      plaintextKey,
    };
  }

  public async getKeyMetadata(
    id: string,
    tenantId: string
  ): Promise<ApiKeyMetadata> {
    const record = await this.apiKeyRepository.findByIdAndTenant(id, tenantId);
    if (!record) {
      throw new NotFoundError(`API key '${id}' not found in tenant.`);
    }
    return toApiKeyMetadata(record);
  }

  public async listKeysByTenant(tenantId: string): Promise<ApiKeyMetadata[]> {
    const records = await this.apiKeyRepository.findByTenant(tenantId);
    return records.map(toApiKeyMetadata);
  }

  public async updateKeyName(
    id: string,
    tenantId: string,
    name: string
  ): Promise<ApiKeyMetadata> {
    const parsed = updateApiKeyNameSchema.safeParse({ name });
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid API key name.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "name",
          message: i.message,
        }))
      );
    }

    const updated = await this.apiKeyRepository.updateName(
      id,
      tenantId,
      parsed.data.name
    );
    return toApiKeyMetadata(updated);
  }

  public async revokeKey(
    id: string,
    tenantId: string
  ): Promise<ApiKeyMetadata> {
    const revoked = await this.apiKeyRepository.revoke(id, tenantId);
    return toApiKeyMetadata(revoked);
  }

  public async rotateKey(
    id: string,
    tenantId: string
  ): Promise<CreateApiKeyResult> {
    const existing = await this.apiKeyRepository.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new NotFoundError(`API key '${id}' not found in tenant.`);
    }

    const envPrefix = existing.keyPrefix.startsWith("mm_dev_") ? "dev" : "live";
    const { plaintextKey, keyPrefix, keyHash } =
      this.generateKeyMaterial(envPrefix);

    const rotated = await this.apiKeyRepository.rotate(id, tenantId, {
      tenantId,
      name: existing.name,
      keyPrefix,
      keyHash,
      expiresAt: existing.expiresAt,
    });

    return {
      apiKey: toApiKeyMetadata(rotated),
      plaintextKey,
    };
  }

  public isKeyUsable(
    record: Pick<ApiKeyRecord, "revokedAt" | "expiresAt">,
    now: Date = new Date()
  ): boolean {
    if (record.revokedAt !== null) {
      return false;
    }
    if (record.expiresAt !== null && record.expiresAt <= now) {
      return false;
    }
    return true;
  }
}
