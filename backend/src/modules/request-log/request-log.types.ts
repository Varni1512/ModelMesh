export interface RequestLogEntry {
  id: string;
  tenantId: string | null;
  requestId: string;
  method: string;
  endpoint: string;
  statusCode: number;
  durationMs: number;
  createdAt: Date;
}

export interface CreateRequestLogInput {
  tenantId?: string | null;
  requestId: string;
  method: string;
  endpoint: string;
  statusCode: number;
  durationMs: number;
}
