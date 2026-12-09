import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { parseApiEnv, type ApiEnv } from '@cosmospos/validation';

export const API_ENV = Symbol('API_ENV');

/**
 * Loads the monorepo root .env (if present) and validates it.
 * Real environment variables always win over the file.
 */
export function loadApiEnv(overrides: Record<string, string | undefined> = {}): ApiEnv {
  loadEnv({ path: path.resolve(__dirname, '../../../../.env'), quiet: true });
  return parseApiEnv({ ...process.env, ...overrides });
}

export type { ApiEnv };
