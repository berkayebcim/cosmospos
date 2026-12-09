import { describe, expect, it, vi } from 'vitest';
import { fetchHealth } from './api';

const body = {
  status: 'ok',
  service: 'cosmospos-api',
  version: '0.1.0',
  timestamp: '2026-12-08T20:00:00.000Z',
  checks: { database: { status: 'up', latencyMs: 2 } },
};

describe('fetchHealth', () => {
  it('returns the API health body and never caches', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
    const result = await fetchHealth(
      fetchImpl as unknown as typeof fetch,
      'http://api.test/api/v1/',
    );
    expect(result).toEqual({ reachable: true, httpStatus: 200, body });
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://api.test/api/v1/health',
      expect.objectContaining({ cache: 'no-store' }),
    );
  });

  it('reports unreachable APIs instead of throwing', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const result = await fetchHealth(fetchImpl as unknown as typeof fetch, 'http://api.test');
    expect(result).toEqual({ reachable: false, error: 'ECONNREFUSED' });
  });
});

describe('fetchHealth configuration', () => {
  it('reports a missing API URL without throwing', async () => {
    const fetchImpl = vi.fn();
    const result = await fetchHealth(fetchImpl as unknown as typeof fetch, null);
    expect(result.reachable).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
