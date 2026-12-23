import type { ProviderMode, TenantStatus, UserRole } from "@prisma/client";
import type {
  ApiKeyAllowedModels,
  ApiKeyRoutingStrategy,
} from "../api-key/api-key.types.js";

export interface AuthenticatedGatewayContext {
  authenticationType: "api_key";
  tenantId: string;
  apiKeyId: string;
  keyPrefix: string;
  tenantStatus: TenantStatus;
  accountMode?: ProviderMode | null;
  allowedModels?: ApiKeyAllowedModels | null;
  defaultRoutingStrategy?: ApiKeyRoutingStrategy;
}

export interface AuthenticatedDashboardContext {
  authenticationType: "jwt";
  userId: string;
  tenantId: string;
  role: UserRole;
  tenantStatus: TenantStatus;
}

export type AuthContext =
  | AuthenticatedGatewayContext
  | AuthenticatedDashboardContext;

export type Permission =
  | "tenant:read"
  | "users:read"
  | "users:write"
  | "keys:read"
  | "keys:write"
  | "provider_configs:read"
  | "provider_configs:write"
  | "usage:read"
  | "billing:read"
  | "billing:write"
  | "gateway:execute";

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  OWNER: [
    "tenant:read",
    "users:read",
    "users:write",
    "keys:read",
    "keys:write",
    "provider_configs:read",
    "provider_configs:write",
    "usage:read",
    "billing:read",
    "billing:write",
    "gateway:execute",
  ],
  ADMIN: [
    "tenant:read",
    "users:read",
    "users:write",
    "keys:read",
    "keys:write",
    "provider_configs:read",
    "provider_configs:write",
    "usage:read",
    "billing:read",
    "billing:write",
    "gateway:execute",
  ],
  DEVELOPER: [
    "tenant:read",
    "keys:read",
    "provider_configs:read",
    "usage:read",
    "billing:read",
    "gateway:execute",
  ],
  VIEWER: [
    "tenant:read",
    "keys:read",
    "provider_configs:read",
    "usage:read",
    "billing:read",
  ],
};

export interface AccessTokenClaims {
  sub: string;
  tid: string;
  role: UserRole;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  tenantId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenId: string | null;
  createdAt: Date;
}
