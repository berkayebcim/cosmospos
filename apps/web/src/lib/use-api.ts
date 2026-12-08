'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './auth-client';

export interface ApiState<T> {
  data: T | undefined;
  error: ApiError | null;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (updater: (prev: T | undefined) => T | undefined) => void;
}

/** GET with loading / error / reload state. A null path skips the request. */
export function useApi<T>(path: string | null): ApiState<T> {
  const [data, setDataState] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!path) return;
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const result = await api<T>(path);
      if (mine === seq.current) setDataState(result);
    } catch (err) {
      if (mine === seq.current) {
        setError(err instanceof ApiError ? err : new ApiError(0, 'Sunucuya ulaşılamadı.'));
      }
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, loading, reload: load, setData: (u) => setDataState(u) };
}

export function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.';
}

/** Field errors from a 400 validation response (`details: [{ path, message }]`). */
export function fieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof ApiError) || !Array.isArray(err.details)) return {};
  const out: Record<string, string> = {};
  for (const d of err.details as { path?: string; message?: string }[]) {
    if (d.path && d.message && !out[d.path]) out[d.path] = d.message;
  }
  return out;
}

export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  }
  const out = s.toString();
  return out ? `?${out}` : '';
}
