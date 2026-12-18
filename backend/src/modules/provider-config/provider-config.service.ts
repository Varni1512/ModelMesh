import type { ProviderConfigStatus } from "@prisma/client";
import { z } from "zod";
import { ValidationError } from "../../utils/errors.js";
import type { ProviderConfigRepository } from "./provider-config.repository.js";
import type {
  CreateProviderConfigInput,
  ProviderConfigRecord,
  SafeProviderConfig,
} from "./provider-config.types.js";

const createProviderConfigSchema = z.object({
  tenantId: z.string().uuid("Invalid tenant ID."),
  provider: z.enum(["GROQ", "OPENAI", "GEMINI", "ANTHROPIC"]),
  mode: z.enum(["BYOK", "MANAGED"]).optional(),
  encryptedCredentials: z.string().nullable().optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "REVOKED"]).optional(),
  defaultModel: z.string().trim().min(1).max(128).nullable().optional(),
});

export function toSafeProviderConfig(
  record: ProviderConfigRecord
): SafeProviderConfig {
  return {
    id: record.id,
    tenantId: record.tenantId,
    provider: record.provider,
    mode: record.mode,
    hasCredentials: Boolean(record.encryptedCredentials),
    status: record.status,
    defaultModel: record.defaultModel,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export class ProviderConfigService {
  constructor(
    private readonly providerConfigRepository: ProviderConfigRepository
  ) {}

  public async createConfig(
    input: CreateProviderConfigInput
  ): Promise<SafeProviderConfig> {
    const parsed = createProviderConfigSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid provider configuration payload.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "body",
          message: i.message,
        }))
      );
    }

    const mode = parsed.data.mode ?? "MANAGED";
    if (mode === "MANAGED" && parsed.data.encryptedCredentials) {
      throw new ValidationError(
        "Managed provider configurations cannot store customer credentials."
      );
    }

    const record = await this.providerConfigRepository.create(parsed.data);
    return toSafeProviderConfig(record);
  }

  public async listByTenant(tenantId: string): Promise<SafeProviderConfig[]> {
    const records = await this.providerConfigRepository.findByTenant(tenantId);
    return records.map(toSafeProviderConfig);
  }

  public async updateStatus(
    id: string,
    tenantId: string,
    status: ProviderConfigStatus
  ): Promise<SafeProviderConfig> {
    const updated = await this.providerConfigRepository.updateStatus(
      id,
      tenantId,
      status
    );
    return toSafeProviderConfig(updated);
  }
}
