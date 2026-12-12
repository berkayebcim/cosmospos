import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, freshIp, login } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

/** Reachable without a session. Anything else must refuse anonymous callers. */
const PUBLIC = [
  /^\/health(\/live)?$/,
  /^\/public\//,
  /^\/files\//,
  /^\/auth\/(login|refresh|logout|mfa\/(verify|enroll\/start|enroll\/confirm)|invitations?\/|password|link|options$)/,
  /^\/(webhooks|integrations\/webhooks|delivery\/webhooks)\//,
];

describe('Security audit (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let routes: { method: 'get' | 'post' | 'put' | 'patch' | 'delete'; path: string }[] = [];

  const open = (r: (typeof routes)[number]) => {
    const agent = request(server);
    return agent[r.method](`${API}${r.path}`);
  };

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    const doc = (await request(server).get(`${API}/docs/openapi.json`).expect(200)).body as {
      paths: Record<string, Record<string, unknown>>;
    };
    routes = Object.entries(doc.paths).flatMap(([p, ops]) =>
      Object.keys(ops).map((method) => ({
        method: method as 'get',
        path: p
          .replace(/^\/?api\/v1/, '')
          .replace(/\{\w+\}/g, '0197a000-0000-7000-8000-000000000000'),
      })),
    );
  });
  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('refuses every non-public route without a session', async () => {
    expect(routes.length).toBeGreaterThan(150);
    const leaks: string[] = [];
    for (const r of routes.filter((x) => !PUBLIC.some((p) => p.test(x.path)))) {
      const res = await open(r).send({});
      if (res.status !== 401) leaks.push(`${r.method} ${r.path} -> ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });

  it('refuses every platform route for a restaurant owner', async () => {
    const t = await createTenant(db, {
      plan: 'enterprise',
      branches: 1,
      users: { owner: { role: 'owner' } },
    });
    const { accessToken } = await login(app, t.users.owner!.email);
    const platform = routes.filter((r) => r.path.startsWith('/platform'));
    expect(platform.length).toBeGreaterThan(5);
    const leaks: string[] = [];
    for (const r of platform) {
      const res = await open(r).set(bearer(accessToken)).send({});
      if (res.status !== 403) leaks.push(`${r.method} ${r.path} -> ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });

  it('never answers 500 to a kitchen user probing every route of the restaurant', async () => {
    const t = await createTenant(db, {
      plan: 'enterprise',
      branches: 1,
      users: { kitchen: { role: 'kitchen_staff', branch: 0 } },
    });
    const { accessToken } = await login(app, t.users.kitchen!.email);
    const bad: string[] = [];
    for (const r of routes.filter((x) => !PUBLIC.some((p) => p.test(x.path)))) {
      // Account and own-notification routes belong to every signed-in user.
      if (/^\/(auth\/|notifications\/read-all$)/.test(r.path)) continue;
      const res = await open(r).set(bearer(accessToken)).send({});
      const readOnly = r.method === 'get';
      if (res.status >= 500 || (!readOnly && res.status < 400)) {
        bad.push(`${r.method} ${r.path} -> ${res.status}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('gives floor staff their own branch, without company tax details', async () => {
    const t = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: {
        kitchen_staff: { role: 'kitchen_staff', branch: 0 },
        waiter: { role: 'waiter', branch: 0 },
        cashier: { role: 'cashier', branch: 0 },
        owner: { role: 'owner' },
      },
    });
    await db.branch.updateMany({
      where: { tenantId: t.tenantId },
      data: { taxNumber: '1234567890' },
    });
    for (const key of ['kitchen_staff', 'waiter', 'cashier']) {
      const { accessToken } = await login(app, t.users[key]!.email);
      const res = await request(server).get(`${API}/branches`).set(bearer(accessToken)).expect(200);
      expect(res.body, key).toHaveLength(1);
      expect(res.body[0]).toMatchObject({ id: t.branches[0]!.id, taxNumber: null });
    }
    const { accessToken } = await login(app, t.users.owner!.email);
    const all = await request(server).get(`${API}/branches`).set(bearer(accessToken)).expect(200);
    expect(all.body).toHaveLength(2);
    expect(all.body[0].taxNumber).toBe('1234567890');
  });

  it('every tenant table has row level security with a policy', async () => {
    const rows = await db.$queryRaw<{ t: string }[]>`
      SELECT c.relname::text AS t FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
      WHERE n.nspname = 'public' AND c.relkind = 'r'
        AND (NOT c.relrowsecurity OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid))`;
    expect(rows.map((r) => r.t)).toEqual([]);
  });

  it('limits ordering per table, not per restaurant Wi-Fi', async () => {
    const ip = freshIp();
    const post = (token: string) =>
      request(server).post(`${API}/public/qr/${token}/orders`).set('X-Forwarded-For', ip).send({});
    const one = 'a'.repeat(43);
    for (let i = 0; i < 10; i++) expect((await post(one)).status).not.toBe(429);
    expect((await post(one)).status).toBe(429);
    expect((await post('b'.repeat(43))).status).not.toBe(429);
  });

  it('sends hardening headers and does not reveal the framework', async () => {
    const res = await request(server).get(`${API}/health/live`).expect(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
    const evil = await request(server)
      .get(`${API}/health/live`)
      .set('Origin', 'https://evil.example');
    expect(evil.headers['access-control-allow-origin']).not.toBe('https://evil.example');
  });
});
