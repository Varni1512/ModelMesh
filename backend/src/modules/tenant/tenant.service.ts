import type { TenantStatus } from "@prisma/client";
import { z } from "zod";
import { NotFoundError, ValidationError } from "../../utils/errors.js";
import type { TenantRepository } from "./tenant.repository.js";
import type { CreateTenantInput, TenantRecord } from "./tenant.types.js";

const createTenantSchema = z.object({
  name: z.string().trim().min(1, "Tenant name is required.").max(120),
  slug: z
    .string()
    .trim()
    .min(2, "Tenant slug must be at least 2 characters.")
    .max(80)
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Tenant slug must be lowercase alphanumeric with hyphens."
    ),
  status: z.enum(["ACTIVE", "SUSPENDED", "DELETED"]).optional(),
});

export class TenantService {
  constructor(private readonly tenantRepository: TenantRepository) {}

  public async createTenant(input: CreateTenantInput): Promise<TenantRecord> {
    const parsed = createTenantSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid tenant payload.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "body",
          message: i.message,
        }))
      );
    }

    return this.tenantRepository.create(parsed.data);
  }

  public async getTenantById(id: string): Promise<TenantRecord> {
    const tenant = await this.tenantRepository.findById(id);
    if (!tenant) {
      throw new NotFoundError(`Tenant '${id}' not found.`);
    }
    return tenant;
  }

  public async getTenantBySlug(slug: string): Promise<TenantRecord> {
    const tenant = await this.tenantRepository.findBySlug(slug);
    if (!tenant) {
      throw new NotFoundError(`Tenant with slug '${slug}' not found.`);
    }
    return tenant;
  }

  public async updateTenantStatus(
    id: string,
    status: TenantStatus
  ): Promise<TenantRecord> {
    await this.getTenantById(id);
    return this.tenantRepository.updateStatus(id, status);
  }
}
