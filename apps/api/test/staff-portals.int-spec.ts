import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  API,
  bearer,
  cookieRequest,
  createTenant,
  freshIp,
  login,
  PASSWORD,
  type TenantFixture,
} from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

/** Separate management, waiter and kitchen logins; staff sessions see only their screen. */
describe('Staff portals (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;

  const attempt = (email: string, portal?: string) =>
    request(server)
      .post(`${API}/auth/login`)
      .set('X-Forwarded-For', freshIp())
      .send({ email, password: PASSWORD, ...(portal ? { portal } : {}) });

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 1,
      users: {
        owner: { role: 'owner' },
        cashier: { role: 'cashier' },
        waiter: { role: 'waiter', branch: 0 },
        cook: { role: 'kitchen_staff', branch: 0 },
        stock: { role: 'stock_manager' },
      },
    });
  });
  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('keeps waiter and kitchen accounts out of the management login', async () => {
    const w = await attempt(a.users.waiter!.email).expect(403);
    expect(w.body.message).toContain('garson girişini');
    const k = await attempt(a.users.cook!.email, 'management').expect(403);
    expect(k.body.message).toContain('mutfak girişini');
    await attempt(a.users.cashier!.email).expect(200);
    await attempt(a.users.owner!.email, 'management').expect(200);
  });

  it('lets only matching accounts into the waiter and kitchen logins', async () => {
    await attempt(a.users.waiter!.email, 'waiter').expect(200);
    await attempt(a.users.cook!.email, 'kitchen').expect(200);
    await attempt(a.users.cook!.email, 'waiter').expect(403);
    await attempt(a.users.waiter!.email, 'kitchen').expect(403);
    // Cashiers also serve tables; a stock manager has no screen there.
    await attempt(a.users.cashier!.email, 'waiter').expect(200);
    await attempt(a.users.stock!.email, 'waiter').expect(403);
    await attempt(a.users.owner!.email, 'kitchen').expect(200);
  });

  it('does not reveal anything before the password is right', async () => {
    const res = await request(server)
      .post(`${API}/auth/login`)
      .set('X-Forwarded-For', freshIp())
      .send({ email: a.users.waiter!.email, password: 'yanlis-sifre-123', portal: 'management' })
      .expect(401);
    expect(res.body.message).not.toContain('garson');
  });

  it('limits a staff session to its own screen even for an owner account', async () => {
    const owner = await login(app, a.users.owner!.email, undefined, 'kitchen');
    const me = await request(server)
      .get(`${API}/auth/me`)
      .set(bearer(owner.accessToken))
      .expect(200);
    expect(me.body.portal).toBe('kitchen');
    expect(me.body.permissions).toContain('kitchen.view');
    expect(me.body.permissions).not.toContain('report.financial');
    expect(me.body.permissions).not.toContain('check.view');
    await request(server)
      .get(`${API}/reports/financial`)
      .set(bearer(owner.accessToken))
      .expect(403);

    const waiter = await login(app, a.users.waiter!.email, undefined, 'waiter');
    const wme = await request(server)
      .get(`${API}/auth/me`)
      .set(bearer(waiter.accessToken))
      .expect(200);
    expect(wme.body.portal).toBe('waiter');
    expect(wme.body.permissions).toContain('service.view');
    expect(wme.body.permissions).not.toContain('kitchen.view');

    const mgmt = await login(app, a.users.owner!.email);
    const mme = await request(server)
      .get(`${API}/auth/me`)
      .set(bearer(mgmt.accessToken))
      .expect(200);
    expect(mme.body.portal).toBe('management');
    expect(mme.body.permissions).toContain('report.financial');
  });

  it('keeps the portal across token refresh', async () => {
    const s = await login(app, a.users.owner!.email, undefined, 'waiter');
    const refreshed = await request(server)
      .post(`${API}/auth/refresh`)
      .set(cookieRequest(s.refreshToken))
      .expect(200);
    const me = await request(server)
      .get(`${API}/auth/me`)
      .set(bearer(refreshed.body.accessToken))
      .expect(200);
    expect(me.body.portal).toBe('waiter');
    expect(me.body.permissions).not.toContain('report.financial');
  });
});
