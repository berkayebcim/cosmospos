import { randomUUID } from 'node:crypto';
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
  type TenantFixture,
} from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

/**
 * The platform administrator sets up a restaurant's integrations (virtual POS keys,
 * cash registers, delivery platforms) from the platform panel. Only integrations: no
 * other tenant data, keys stay write-only, every change names the administrator.
 */
describe('Platform panel: integrations of a restaurant (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  let admin: { id: string; email: string };
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);
  const base = () => `${API}/platform/tenants/${a.tenantId}`;

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: { owner: { role: 'owner' }, manager: { role: 'manager' } },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    t['a.owner'] = (await login(app, a.users.owner!.email)).accessToken;
    t['a.manager'] = (await login(app, a.users.manager!.email)).accessToken;
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
    admin = await createPlatformAdmin(db);
    t.admin = (await loginPlatformAdmin(app, admin.email)).accessToken;
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });

  it('is for platform administrators only', async () => {
    await request(server).get(`${base()}/integrations`).set(as('a.owner')).expect(403);
    await request(server).get(`${base()}/fiscal-devices`).set(as('a.manager')).expect(403);
    await request(server).get(`${base()}/payment-accounts`).expect(401);
    // The administrator has no restaurant of their own.
    await request(server).get(`${API}/fiscal-devices`).set(as('admin')).expect(403);
    await request(server)
      .get(`${API}/platform/tenants/${randomUUID()}/integrations`)
      .set(as('admin'))
      .expect(404);
  });

  it('lists the restaurant’s branches and modules', async () => {
    const res = await request(server).get(`${base()}/integrations`).set(as('admin')).expect(200);
    expect(res.body.branches.map((x: { id: string }) => x.id)).toEqual(a.branches.map((x) => x.id));
    expect(res.body.usable).toBe(true);
    expect(res.body.modules).toContain('module.pos');
  });

  it('registers a cash register the restaurant then sees, audited under the admin', async () => {
    const created = await request(server)
      .post(`${base()}/fiscal-devices`)
      .set(as('admin'))
      .send({
        branchId: a.branches[1]!.id,
        name: 'Kasa 2',
        brand: 'beko',
        model: '300TR',
        serialNo: `BK${Date.now().toString().slice(-8)}`,
        connection: 'gmp3',
        departments: { '1000': 1 },
      })
      .expect(201);
    const id = created.body.id as string;

    // Another restaurant's branch is refused.
    await request(server)
      .post(`${base()}/fiscal-devices`)
      .set(as('admin'))
      .send({
        branchId: b.branches[0]!.id,
        name: 'Yanlış',
        brand: 'beko',
        serialNo: 'ZZ12345678',
        connection: 'gmp3',
        departments: {},
      })
      .expect(404);

    const own = await request(server).get(`${API}/fiscal-devices`).set(as('a.owner')).expect(200);
    expect(own.body.devices.map((d: { id: string }) => d.id)).toEqual([id]);
    const other = await request(server).get(`${API}/fiscal-devices`).set(as('b.owner')).expect(200);
    expect(other.body.devices).toEqual([]);

    const token = await request(server)
      .post(`${base()}/fiscal-devices/${id}/bridge-token`)
      .set(as('admin'))
      .expect(201);
    expect(token.body.token).toMatch(/^okc_/);

    const audit = await db.auditLog.findMany({
      where: { tenantId: a.tenantId, entityId: id },
      orderBy: { createdAt: 'asc' },
      select: { action: true, actorUserId: true },
    });
    expect(audit).toEqual([
      { action: 'fiscal_device.created', actorUserId: admin.id },
      { action: 'fiscal_device.bridge_token_issued', actorUserId: admin.id },
    ]);
  });

  it('saves virtual POS keys write-only', async () => {
    const saved = await request(server)
      .put(`${base()}/payment-accounts`)
      .set(as('admin'))
      .send({
        provider: 'iyzico',
        isSandbox: true,
        credentials: { apiKey: 'sandbox-api-key-1', secretKey: 'sandbox-secret-key-1' },
      })
      .expect(200);
    expect(JSON.stringify(saved.body)).not.toContain('sandbox-secret-key-1');
    const own = await request(server).get(`${API}/payment-accounts`).set(as('a.owner')).expect(200);
    expect(own.body.accounts).toMatchObject([
      { provider: 'iyzico', status: 'pending', isSandbox: true },
    ]);
    expect(JSON.stringify(own.body)).not.toContain('sandbox-api-key-1');
    const other = await request(server)
      .get(`${API}/payment-accounts`)
      .set(as('b.owner'))
      .expect(200);
    expect(other.body.accounts).toEqual([]);
  });

  it('manages delivery platform channels', async () => {
    const list = await request(server)
      .get(`${base()}/delivery/channels`)
      .set(as('admin'))
      .expect(200);
    expect(list.body).toEqual([]);
    // Menu is readable for matching platform items to products; another restaurant's is not.
    await request(server)
      .get(`${base()}/branches/${a.branches[0]!.id}/menu`)
      .set(as('admin'))
      .expect(200);
    await request(server)
      .get(`${base()}/branches/${b.branches[0]!.id}/menu`)
      .set(as('admin'))
      .expect(404);
  });
});
