import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  API,
  bearer,
  createPlatformAdmin,
  createTenant,
  login,
  loginPlatformAdmin,
} from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

describe('Phase 13 marketing site: plans and demo requests (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let admin = '';
  let adminId = '';
  let owner = '';
  const ip = `10.13.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const company = `Test Lokantası ${Date.now()}`;
  const valid = {
    fullName: 'Ayşe Test',
    companyName: company,
    email: 'Ayse@Example.com',
    phone: '+90 555 000 00 00',
    branchCount: 2,
    message: 'Demo istiyoruz',
    kvkkConsent: true,
  };

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    const a = await createPlatformAdmin(db);
    adminId = a.id;
    admin = (await loginPlatformAdmin(app, a.email)).accessToken;
    const t = await createTenant(db, {
      plan: 'pro',
      branches: 1,
      users: { owner: { role: 'owner' } },
    });
    owner = (await login(app, t.users.owner!.email)).accessToken;
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('lists only active public plans without authentication', async () => {
    const res = await request(server).get(`${API}/public/plans`).expect(200);
    expect(res.body.length).toBeGreaterThan(0);
    expect(
      res.body.every((p: { isActive: boolean; isPublic: boolean }) => p.isActive && p.isPublic),
    ).toBe(true);
    expect(res.body[0]).not.toHaveProperty('subscriptionCount');
  });

  it('requires consent and valid fields', async () => {
    const res = await request(server)
      .post(`${API}/public/demo-requests`)
      .set('X-Forwarded-For', ip)
      .send({ ...valid, kvkkConsent: false, email: 'x' })
      .expect(400);
    const paths = res.body.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['kvkkConsent', 'email']));
  });

  it('stores the request, notifies platform staff; honeypot is silently dropped', async () => {
    await request(server)
      .post(`${API}/public/demo-requests`)
      .set('X-Forwarded-For', ip)
      .send(valid)
      .expect(201, { received: true });
    await request(server)
      .post(`${API}/public/demo-requests`)
      .set('X-Forwarded-For', ip)
      .send({ ...valid, companyName: `${company} bot`, website: 'http://spam' })
      .expect(201, { received: true });
    const rows = await db.demoRequest.findMany({ where: { companyName: { startsWith: company } } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email: 'ayse@example.com', ipAddress: ip, status: 'new' });
    const n = await db.notification.findFirst({
      where: { userId: adminId, title: { contains: company } },
    });
    expect(n).not.toBeNull();
  });

  it('rate limits per IP', async () => {
    const other = `10.14.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
    for (let i = 0; i < 5; i++) {
      await request(server)
        .post(`${API}/public/demo-requests`)
        .set('X-Forwarded-For', other)
        .send({ ...valid, website: 'bot' })
        .expect(201);
    }
    await request(server)
      .post(`${API}/public/demo-requests`)
      .set('X-Forwarded-For', other)
      .send(valid)
      .expect(429);
  });

  it('platform lists and updates requests (audited); restaurants cannot', async () => {
    await request(server).get(`${API}/platform/demo-requests`).set(bearer(owner)).expect(403);
    const list = await request(server)
      .get(`${API}/platform/demo-requests?status=new&pageSize=100`)
      .set(bearer(admin))
      .expect(200);
    const mine = list.body.items.find((d: { companyName: string }) => d.companyName === company);
    expect(mine).toBeTruthy();
    const upd = await request(server)
      .patch(`${API}/platform/demo-requests/${mine.id}`)
      .set(bearer(admin))
      .send({ status: 'contacted' })
      .expect(200);
    expect(upd.body.status).toBe('contacted');
    const log = await db.auditLog.findFirst({
      where: { action: 'platform.demo_request.updated', entityId: mine.id },
    });
    expect(log).not.toBeNull();
  });
});
