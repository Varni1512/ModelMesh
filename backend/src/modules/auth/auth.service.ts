import type { ProviderMode, UserRole, UserStatus } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import {
  ConflictError,
  DatabaseUnavailableError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "../../utils/errors.js";
import type { DatabaseService } from "../database/database.service.js";
import type { TenantRepository } from "../tenant/tenant.repository.js";
import type { UserRepository } from "../user/user.repository.js";
import type { SafeUserRecord, UserRecord } from "../user/user.types.js";
import type { PasswordService } from "./password.service.js";
import type { RefreshTokenRepository } from "./refresh-token.repository.js";
import type { TokenService } from "./token.service.js";

const registerSchema = z.object({
  tenantName: z.string().trim().min(1).max(120),
  tenantSlug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Tenant slug must be lowercase alphanumeric with hyphens."
    ),
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(255),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128),
  tenantSlug: z.string().trim().min(2).max(80).optional(),
});

export interface SafeTenantRecord {
  id: string;
  name: string;
  slug: string;
  accountMode: ProviderMode | null;
}

export interface AuthTokensResult {
  accessToken: string;
  refreshToken: string;
  user: SafeUserRecord;
  tenant: SafeTenantRecord;
}

export function toSafeUser(user: UserRecord): SafeUserRecord {
  return {
    id: user.id,
    tenantId: user.tenantId,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

export interface AuthServiceDependencies {
  databaseService: DatabaseService;
  tenantRepository: TenantRepository;
  userRepository: UserRepository;
  refreshTokenRepository: RefreshTokenRepository;
  passwordService: PasswordService;
  tokenService: TokenService;
}

export class AuthService {
  private readonly databaseService: DatabaseService;
  private readonly tenantRepository: TenantRepository;
  private readonly userRepository: UserRepository;
  private readonly refreshTokenRepository: RefreshTokenRepository;
  private readonly passwordService: PasswordService;
  private readonly tokenService: TokenService;

  constructor(deps: AuthServiceDependencies) {
    this.databaseService = deps.databaseService;
    this.tenantRepository = deps.tenantRepository;
    this.userRepository = deps.userRepository;
    this.refreshTokenRepository = deps.refreshTokenRepository;
    this.passwordService = deps.passwordService;
    this.tokenService = deps.tokenService;
  }

  /**
   * Safe tenant onboarding: creates a new tenant and its initial OWNER user atomically.
   * Never allows public registration to join or claim an existing tenant.
   */
  public async register(input: unknown): Promise<AuthTokensResult> {
    const parsed = registerSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid registration payload.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "body",
          message: i.message,
        }))
      );
    }

    const client = this.databaseService.getClient();
    if (!client) {
      throw new DatabaseUnavailableError();
    }

    const passwordHash = await this.passwordService.hash(parsed.data.password);

    let createdTenant: { id: string; name: string; slug: string };
    let createdUser: UserRecord;

    try {
      const result = await client.$transaction(async (tx) => {
        const tenant = await tx.tenant.create({
          data: {
            name: parsed.data.tenantName,
            slug: parsed.data.tenantSlug,
            status: "ACTIVE",
          },
        });

        const user = await tx.user.create({
          data: {
            tenantId: tenant.id,
            email: parsed.data.email.toLowerCase(),
            name: parsed.data.name,
            passwordHash,
            role: "OWNER",
            status: "ACTIVE",
          },
        });

        return { tenant, user };
      });

      createdTenant = result.tenant;
      createdUser = result.user;
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictError(
          `Tenant with slug '${parsed.data.tenantSlug}' already exists.`
        );
      }
      throw error;
    }

    return this.issueTokens(createdUser, createdTenant);
  }

  public async login(input: unknown): Promise<AuthTokensResult> {
    const parsed = loginSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid login payload.",
        parsed.error.issues.map((i) => ({
          path: i.path.join(".") || "body",
          message: i.message,
        }))
      );
    }

    const matches = await this.userRepository.findByEmailWithTenant(
      parsed.data.email,
      parsed.data.tenantSlug
    );

    if (matches.length !== 1) {
      throw new UnauthorizedError("Invalid email or password.");
    }

    const user = matches[0];
    if (
      !user.passwordHash ||
      user.status !== "ACTIVE" ||
      user.tenant.status !== "ACTIVE"
    ) {
      throw new UnauthorizedError("Invalid email or password.");
    }

    const passwordValid = await this.passwordService.verify(
      user.passwordHash,
      parsed.data.password
    );
    if (!passwordValid) {
      throw new UnauthorizedError("Invalid email or password.");
    }

    return this.issueTokens(user, user.tenant);
  }

  public async refresh(rawRefreshToken: string): Promise<AuthTokensResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedError("Refresh token is required.");
    }

    const tokenHash = this.tokenService.hashRefreshToken(rawRefreshToken);
    const existing = await this.refreshTokenRepository.findByHash(tokenHash);

    if (!existing) {
      throw new UnauthorizedError("Invalid refresh token.");
    }

    // Reuse detection: if an already-revoked refresh token is presented, revoke the entire session family
    if (existing.revokedAt !== null) {
      await this.refreshTokenRepository.revokeFamily(
        existing.familyId,
        existing.tenantId
      );
      throw new UnauthorizedError(
        "Refresh token reuse detected. Session revoked."
      );
    }

    if (existing.expiresAt <= new Date()) {
      throw new UnauthorizedError("Refresh token expired.");
    }

    const [user, tenant] = await Promise.all([
      this.userRepository.findByIdAndTenant(existing.userId, existing.tenantId),
      this.tenantRepository.findById(existing.tenantId),
    ]);

    if (
      !user ||
      !tenant ||
      user.status !== "ACTIVE" ||
      tenant.status !== "ACTIVE"
    ) {
      throw new UnauthorizedError("Account or tenant is not active.");
    }

    const nextRefresh = this.tokenService.generateRefreshToken();
    await this.refreshTokenRepository.rotate(existing.id, existing.tenantId, {
      userId: user.id,
      tenantId: tenant.id,
      familyId: existing.familyId,
      tokenHash: nextRefresh.tokenHash,
      expiresAt: nextRefresh.expiresAt,
    });

    const accessToken = await this.tokenService.signAccessToken({
      sub: user.id,
      tid: tenant.id,
      role: user.role,
    });

    return {
      accessToken,
      refreshToken: nextRefresh.rawToken,
      user: toSafeUser(user),
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        accountMode: tenant.accountMode ?? null,
      },
    };
  }

  public async logout(rawRefreshToken?: string): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }
    const tokenHash = this.tokenService.hashRefreshToken(rawRefreshToken);
    await this.refreshTokenRepository.revokeByHash(tokenHash);
  }

  public async getMe(
    userId: string,
    tenantId: string
  ): Promise<SafeUserRecord> {
    const user = await this.userRepository.findByIdAndTenant(userId, tenantId);
    if (!user) {
      throw new NotFoundError("User not found.");
    }
    return toSafeUser(user);
  }

  public async getMeWithTenant(
    userId: string,
    tenantId: string
  ): Promise<{ user: SafeUserRecord; tenant: SafeTenantRecord | null }> {
    const [user, tenant] = await Promise.all([
      this.userRepository.findByIdAndTenant(userId, tenantId),
      this.tenantRepository.findById(tenantId),
    ]);
    if (!user) {
      throw new NotFoundError("User not found.");
    }
    return {
      user: toSafeUser(user),
      tenant: tenant
        ? {
            id: tenant.id,
            name: tenant.name,
            slug: tenant.slug,
            accountMode: tenant.accountMode ?? null,
          }
        : null,
    };
  }

  public async setAccountMode(params: {
    tenantId: string;
    actorRole: UserRole;
    mode: ProviderMode;
  }): Promise<SafeTenantRecord> {
    const tenant = await this.tenantRepository.findById(params.tenantId);
    if (!tenant) {
      throw new NotFoundError("Tenant not found.");
    }

    if (
      tenant.accountMode !== null &&
      params.actorRole !== "OWNER" &&
      params.actorRole !== "ADMIN"
    ) {
      throw new ForbiddenError(
        "Only workspace owners or admins can switch account usage mode."
      );
    }

    const updated = await this.tenantRepository.updateAccountMode(
      params.tenantId,
      params.mode
    );

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      accountMode: updated.accountMode ?? null,
    };
  }

  /**
   * Enforces privilege-escalation rules when updating a tenant user's role or status.
   */
  public async updateTenantUserRoleOrStatus(params: {
    actorUserId: string;
    actorRole: UserRole;
    tenantId: string;
    targetUserId: string;
    role?: UserRole;
    status?: UserStatus;
  }): Promise<SafeUserRecord> {
    const { actorUserId, actorRole, tenantId, targetUserId, role, status } =
      params;

    if (actorRole !== "OWNER" && actorRole !== "ADMIN") {
      throw new ForbiddenError("Insufficient permissions to manage users.");
    }

    if (actorUserId === targetUserId && role && role !== actorRole) {
      throw new ForbiddenError("Users cannot modify their own role.");
    }

    const target = await this.userRepository.findByIdAndTenant(
      targetUserId,
      tenantId
    );
    if (!target) {
      throw new NotFoundError(`User '${targetUserId}' not found in tenant.`);
    }

    if (actorRole === "ADMIN") {
      if (target.role === "OWNER") {
        throw new ForbiddenError(
          "Admins cannot modify or remove the tenant owner."
        );
      }
      if (role === "OWNER") {
        throw new ForbiddenError("Admins cannot grant OWNER privileges.");
      }
    }

    const updated = await this.userRepository.updateRoleAndStatus(
      targetUserId,
      tenantId,
      { role, status }
    );
    return toSafeUser(updated);
  }

  private async issueTokens(
    user: UserRecord,
    tenant: {
      id: string;
      name: string;
      slug: string;
      accountMode?: ProviderMode | null;
    }
  ): Promise<AuthTokensResult> {
    const familyId = uuidv4();
    const refresh = this.tokenService.generateRefreshToken();

    await this.refreshTokenRepository.create({
      userId: user.id,
      tenantId: tenant.id,
      familyId,
      tokenHash: refresh.tokenHash,
      expiresAt: refresh.expiresAt,
    });

    const accessToken = await this.tokenService.signAccessToken({
      sub: user.id,
      tid: tenant.id,
      role: user.role,
    });

    return {
      accessToken,
      refreshToken: refresh.rawToken,
      user: toSafeUser(user),
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        accountMode: tenant.accountMode ?? null,
      },
    };
  }
}
