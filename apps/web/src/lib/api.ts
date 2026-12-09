import type { HealthCheckResult } from '@cosmospos/types';

/**
 * Server-side calls prefer API_INTERNAL_URL (e.g. http://api:4000/api/v1 inside
 * Docker); browsers use NEXT_PUBLIC_API_URL.
 */
export function apiBaseUrl(): string | null {
  const url =
    typeof window === 'undefined'
      ? (process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL)
      : process.env.NEXT_PUBLIC_API_URL;
  return url ? url.replace(/\/+$/, '') : null;
}

export type HealthResult =
  | { reachable: true; httpStatus: number; body: HealthCheckResult }
  | { reachable: false; error: string };

/** Fetches live API health. Never cached: the status page must show reality. */
export async function fetchHealth(
  fetchImpl: typeof fetch = fetch,
  baseUrl: string | null = apiBaseUrl(),
): Promise<HealthResult> {
  if (!baseUrl)
    return { reachable: false, error: 'API adresi yapılandırılmamış (NEXT_PUBLIC_API_URL).' };
  try {
    const res = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/health`, {
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(3000),
    });
    const body = (await res.json()) as HealthCheckResult;
    return { reachable: true, httpStatus: res.status, body };
  } catch (err) {
    return { reachable: false, error: err instanceof Error ? err.message : String(err) };
  }
}
