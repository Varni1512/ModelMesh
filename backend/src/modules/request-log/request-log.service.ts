import type { RequestLogRepository } from "./request-log.repository.js";
import type {
  CreateRequestLogInput,
  RequestLogEntry,
} from "./request-log.types.js";

export class RequestLogService {
  constructor(private readonly requestLogRepository: RequestLogRepository) {}

  public async recordLog(
    input: CreateRequestLogInput
  ): Promise<RequestLogEntry> {
    return this.requestLogRepository.create(input);
  }

  public async recordLogSafely(input: CreateRequestLogInput): Promise<void> {
    try {
      await this.requestLogRepository.create(input);
    } catch (error) {
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          event: "request_log.persistence_failed",
          requestId: input.requestId,
          message:
            error instanceof Error
              ? error.message
              : "Failed to persist request log",
        })
      );
    }
  }

  public async getRecentByTenant(
    tenantId: string,
    limit = 50
  ): Promise<RequestLogEntry[]> {
    return this.requestLogRepository.findRecentByTenant(tenantId, limit);
  }
}
