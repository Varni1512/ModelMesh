import { PrismaClient } from "@prisma/client";
import { env } from "../../config/env.js";

export function createPrismaClient(
  datasourceUrl: string = env.database.url
): PrismaClient {
  return new PrismaClient({
    datasources: {
      db: {
        url: datasourceUrl,
      },
    },
    log: env.nodeEnv === "development" ? ["warn", "error"] : ["error"],
  });
}
