import type { PrismaClient } from "@prisma/client";
import { env } from "../../config/env.js";
import type { DatabaseHealthStatus } from "./database.types.js";
import type { DatabaseService } from "./database.service.js";

export async function checkDatabaseHealth(
  databaseService: DatabaseService
): Promise<DatabaseHealthStatus> {
  return databaseService.checkHealth();
}

export function buildDatabaseUrlWithPool(
  baseUrl: string = env.database.url,
  poolSize: number = env.database.poolSize,
  connectTimeoutMs: number = env.database.connectTimeoutMs
): string {
  try {
    const url = new URL(baseUrl);
    if (!url.searchParams.has("connection_limit")) {
      url.searchParams.set("connection_limit", String(poolSize));
    }
    if (!url.searchParams.has("connect_timeout")) {
      url.searchParams.set(
        "connect_timeout",
        String(Math.max(1, Math.ceil(connectTimeoutMs / 1000)))
      );
    }
    return url.toString();
  } catch {
    return baseUrl;
  }
}

export type PrismaClientLike = Pick<
  PrismaClient,
  "$connect" | "$disconnect" | "$queryRaw" | "$transaction"
>;
