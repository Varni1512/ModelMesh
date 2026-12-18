import type { UserRole, UserStatus } from "@prisma/client";

export interface UserRecord {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateUserInput {
  tenantId: string;
  email: string;
  name: string;
  role?: UserRole;
  status?: UserStatus;
}
