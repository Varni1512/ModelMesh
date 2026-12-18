import type { PrismaClient } from "@prisma/client";
import { DatabaseUnavailableError } from "../../utils/errors.js";
import type { DatabaseService } from "../database/database.service.js";
import type {
  CreateRequestLogInput,
  RequestLogEntry,
} from "./request-log.types.js";

export class RequestLogRepository {
  constructor(private readonly databaseService: DatabaseService) {}

  private requireClient(): PrismaClient {
    const client = this.databaseService.getClient();
    if (!client) {
      throw new DatabaseUnavailableError();
    }
    return client;
  }

  public async create(input: CreateRequestLogInput): Promise<RequestLogEntry> {
    const client = this.requireClient();
    return client.requestLog.create({
      data: {
        tenantId: input.tenantId ?? null,
        requestId: input.requestId,
        method: input.method.toUpperCase().slice(0, 12),
        endpoint: input.endpoint.slice(0, 255),
        statusCode: input.statusCode,
        durationMs: Math.max(0, Math.round(input.durationMs)),
      },
    });
  }

  public async findRecentByTenant(
    tenantId: string,
    limit = 50
  ): Promise<RequestLogEntry[]> {
    const client = this.requireClient();
    return client.requestLog.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  }
}
