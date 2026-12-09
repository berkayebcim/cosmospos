/** Shapes returned by public API endpoints. */

export interface HealthCheckResult {
  status: 'ok' | 'degraded';
  service: 'cosmospos-api';
  version: string;
  timestamp: string;
  checks: {
    database: { status: 'up' | 'down'; latencyMs: number | null };
  };
}

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string;
  requestId?: string;
  details?: unknown;
}
