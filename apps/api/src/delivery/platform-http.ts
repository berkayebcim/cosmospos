import { PlatformError } from './adapters.js';

/** Overridden only by tests (local fake servers); never configurable at run time. */
export const DELIVERY_ENDPOINTS = {
  trendyol: 'https://api.tgoapis.com',
  getir: 'https://food-external-api-gateway.getirapi.com',
  /** Restaurants enter their Yemeksepeti middleware address; only these hosts are allowed. */
  yemeksepetiUrl: /^https:\/\/[a-z0-9.-]+\.restaurant-partners\.com$/,
};

const TIMEOUT_MS = 10_000;
/** Worth another try: busy, conflicting state for a moment, or the platform is down. */
const RETRY = [408, 409, 425, 429];

/** JSON request to a platform. 2xx → parsed body (null when empty), anything else throws. */
export async function platformRequest(
  platform: string,
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  headers: Record<string, string>,
  body?: object | URLSearchParams,
): Promise<unknown> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body && !(body instanceof URLSearchParams)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...headers,
      },
      body: body instanceof URLSearchParams ? body : body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (err) {
    throw new PlatformError(`${platform} servisine ulaşılamadı (${(err as Error).name}).`, false);
  }
  if (!res.ok) {
    const why =
      res.status === 401 || res.status === 403
        ? 'anahtarlar kabul edilmedi'
        : text.replace(/\s+/g, ' ').slice(0, 200) || 'açıklama yok';
    throw new PlatformError(
      `${platform} isteği reddetti (${res.status}): ${why}`,
      res.status < 500 && !RETRY.includes(res.status),
      res.status,
    );
  }
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new PlatformError(`${platform} beklenmeyen bir yanıt verdi.`, false, res.status);
  }
}

// --- defensive readers for foreign JSON ----------------------------------------------------

export type Json = Record<string, unknown>;
export const obj = (v: unknown): Json =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {};
export const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
export const text = (v: unknown): string =>
  typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
export const clip = (v: string, max: number): string | null => (v ? v.slice(0, max) : null);
/** "123.45" or 123.45 (TL) → minor units; null when missing. */
export const minor = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};
