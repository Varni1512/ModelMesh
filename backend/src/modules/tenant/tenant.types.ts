import type { ProviderMode, TenantStatus } from "@prisma/client";

export interface TenantRecord {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  accountMode: ProviderMode | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateTenantInput {
  name: string;
  slug: string;
  status?: TenantStatus;
  accountMode?: ProviderMode | null;
}

export interface UpdateTenantStatusInput {
  id: string;
  status: TenantStatus;
}
