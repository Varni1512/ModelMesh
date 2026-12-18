import type { UserRole, UserStatus } from "@prisma/client";
import { z } from "zod";
import { ValidationError } from "../../utils/errors.js";
import type { UserRepository } from "./user.repository.js";
import type { CreateUserInput, UserRecord } from "./user.types.js";

const createUserSchema = z.object({
  tenantId: z.string().uuid("Invalid tenant ID."),
  email: z.string().trim().email("Invalid email address.").max(255),
  name: z.string().trim().min(1, "Name is required.").max(120),
  role: z.enum(["OWNER", "ADMIN", "DEVELOPER", "VIEWER"]).optional(),
  status: z.enum(["ACTIVE", "INVITED", "SUSPENDED", "DELETED"]).optional(),
});

export class UserService {
  constructor(private readonly userRepository: UserRepository) {}

  public async createUser(input: CreateUserInput): Promise<UserRecord> {
    const parsed = createUserSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid user payload.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "body",
          message: i.message,
        }))
      );
    }

    return this.userRepository.create(parsed.data);
  }

  public async listUsersByTenant(tenantId: string): Promise<UserRecord[]> {
    return this.userRepository.findByTenant(tenantId);
  }

  public async updateUser(
    id: string,
    tenantId: string,
    updates: { role?: UserRole; status?: UserStatus }
  ): Promise<UserRecord> {
    return this.userRepository.updateRoleAndStatus(id, tenantId, updates);
  }
}
