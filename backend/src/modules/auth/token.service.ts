import { createHash, randomBytes } from "node:crypto";
import type { UserRole } from "@prisma/client";
import { jwtVerify, SignJWT } from "jose";
import { env } from "../../config/env.js";
import { UnauthorizedError } from "../../utils/errors.js";
import type { AccessTokenClaims } from "./auth.types.js";

export interface TokenServiceOptions {
  secret?: string;
  accessTtl?: string;
  issuer?: string;
  audience?: string;
  refreshTtlDays?: number;
}

export class TokenService {
  private readonly secretKey: Uint8Array;
  private readonly accessTtl: string;
  private readonly issuer: string;
  private readonly audience: string;
  private readonly refreshTtlDays: number;

  constructor(options: TokenServiceOptions = {}) {
    const secret = options.secret ?? env.auth.jwtAccessSecret;
    this.secretKey = new TextEncoder().encode(secret);
    this.accessTtl = options.accessTtl ?? env.auth.jwtAccessTtl;
    this.issuer = options.issuer ?? env.auth.jwtIssuer;
    this.audience = options.audience ?? env.auth.jwtAudience;
    this.refreshTtlDays = options.refreshTtlDays ?? env.auth.jwtRefreshTtlDays;
  }

  public async signAccessToken(claims: AccessTokenClaims): Promise<string> {
    return new SignJWT({
      tid: claims.tid,
      role: claims.role,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(claims.sub)
      .setIssuer(this.issuer)
      .setAudience(this.audience)
      .setIssuedAt()
      .setExpirationTime(this.accessTtl)
      .sign(this.secretKey);
  }

  public async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    try {
      const { payload } = await jwtVerify(token, this.secretKey, {
        issuer: this.issuer,
        audience: this.audience,
      });

      if (
        typeof payload.sub !== "string" ||
        typeof payload.tid !== "string" ||
        typeof payload.role !== "string"
      ) {
        throw new UnauthorizedError("Invalid access token claims.");
      }

      return {
        sub: payload.sub,
        tid: payload.tid,
        role: payload.role as UserRole,
      };
    } catch {
      throw new UnauthorizedError("Invalid or expired access token.");
    }
  }

  public generateRefreshToken(): {
    rawToken: string;
    tokenHash: string;
    expiresAt: Date;
  } {
    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = this.hashRefreshToken(rawToken);
    const expiresAt = new Date(
      Date.now() + this.refreshTtlDays * 24 * 60 * 60 * 1000
    );
    return { rawToken, tokenHash, expiresAt };
  }

  public hashRefreshToken(rawToken: string): string {
    return createHash("sha256").update(rawToken).digest("hex");
  }
}
