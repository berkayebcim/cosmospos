'use client';

import type { ApiErrorBody, AuthenticatedResponse } from '@cosmospos/types';
import { apiBaseUrl } from './api';

/**
 * Browser session handling.
 *  - The access token lives only in memory (never localStorage).
 *  - The refresh token is an HttpOnly cookie scoped to /api/v1/auth.
 *  - Refreshes are serialized across tabs with the Web Locks API, because a
 *    rotated refresh token presented twice ends the whole session family.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let expiresAt = 0;
let inFlight: Promise<boolean> | null = null;
const listeners = new Set<(authenticated: boolean) => void>();

export function onSessionChange(listener: (authenticated: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setSession(res: AuthenticatedResponse): void {
  accessToken = res.accessToken;
  expiresAt = Date.now() + res.expiresIn * 1000;
  listeners.forEach((l) => l(true));
}

export function clearSession(): void {
  accessToken = null;
  expiresAt = 0;
  listeners.forEach((l) => l(false));
}

function baseUrl(): string {
  const url = apiBaseUrl();
  if (!url) throw new ApiError(0, 'API adresi yapılandırılmamış (NEXT_PUBLIC_API_URL).');
  return url;
}

async function parseError(res: Response): Promise<ApiError> {
  let body: Partial<ApiErrorBody> = {};
  try {
    body = (await res.json()) as ApiErrorBody;
  } catch {
    /* non-JSON error */
  }
  const message =
    res.status === 429
      ? 'Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.'
      : res.status === 400 && Array.isArray(body.details)
        ? 'Girdiğiniz bilgileri kontrol edin.'
        : (body.message ?? 'Beklenmeyen bir hata oluştu.');
  return new ApiError(res.status, message, body.details);
}

async function doRefresh(): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl()}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'cosmospos' },
    });
    if (!res.ok) {
      clearSession();
      return false;
    }
    setSession((await res.json()) as AuthenticatedResponse);
    return true;
  } catch {
    return false;
  }
}

/** Single-flight refresh, serialized across tabs where Web Locks exist. */
export function refreshSession(): Promise<boolean> {
  inFlight ??= (async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.locks) {
        return await navigator.locks.request('cosmospos-refresh', doRefresh);
      }
      return await doRefresh();
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

async function ensureFreshToken(): Promise<string | null> {
  if (accessToken && Date.now() < expiresAt - 30_000) return accessToken;
  return (await refreshSession()) ? accessToken : null;
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Send the bearer token (default true). */
  auth?: boolean;
  /** Send the refresh cookie (auth endpoints that set or read it). */
  withCookie?: boolean;
  /** Return the response body as a Blob (file downloads) instead of JSON. */
  blob?: boolean;
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, withCookie = false, blob = false } = options;
  // FormData (file uploads) sets its own multipart boundary header.
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const send = async (token: string | null) =>
    fetch(`${baseUrl()}${path}`, {
      method,
      credentials: withCookie ? 'include' : 'omit',
      headers: {
        accept: blob ? '*/*' : 'application/json',
        ...(body !== undefined && !isForm ? { 'content-type': 'application/json' } : {}),
        ...(withCookie ? { 'X-Requested-With': 'cosmospos' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: isForm ? (body as FormData) : body !== undefined ? JSON.stringify(body) : undefined,
    });

  let token = auth ? await ensureFreshToken() : null;
  if (auth && !token) throw new ApiError(401, 'Oturum açmanız gerekiyor.');
  let res = await send(token);
  if (auth && res.status === 401 && (await refreshSession())) {
    token = accessToken;
    res = await send(token);
  }
  if (!res.ok) {
    if (auth && res.status === 401) clearSession();
    throw await parseError(res);
  }
  if (res.status === 204) return undefined as T;
  if (blob) return (await res.blob()) as T;
  return (await res.json()) as T;
}

export async function logout(): Promise<void> {
  try {
    await api<void>('/auth/logout', { method: 'POST', auth: false, withCookie: true });
  } finally {
    clearSession();
  }
}
