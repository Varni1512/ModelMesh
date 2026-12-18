import type { TenantStatus } from "@prisma/client";

export interface TenantRecord {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateTenantInput {
  name: string;
  slug: string;
  status?: TenantStatus;
}

export interface UpdateTenantStatusInput {
  id: string;
  status: TenantStatus;
}
