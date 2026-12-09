import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SubscriptionsService } from '../src/subscriptions/subscriptions.service.js';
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
import { localDay } from '../src/pos/day-range.js';

const DAY = 86_400_000;

describe('Phase 12 subscriptions: plan modules, limits, change requests, lifecycle, invoices (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let starter: TenantFixture;
  let other: TenantFixture;
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);
  let admin = '';
  let proId = '';
  const today = localDay();

  const subOf = (tenantId: string) =>
    db.subscription.findFirstOrThrow({ where: { tenantId }, orderBy: { createdAt: 'desc' } });

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    starter = await createTenant(db, {
      plan: 'starter',
      branches: 1,
      users: { owner: { role: 'owner' }, manager: { role: 'manager' } },
    });
    other = await createTenant(db, {
      plan: 'pro',
      branches: 1,
      users: { owner: { role: 'owner' } },
    });
    t['s.owner'] = (await login(app, starter.users.owner!.email)).accessToken;
    t['s.manager'] = (await login(app, starter.users.manager!.email)).accessToken;
    t['o.owner'] = (await login(app, other.users.owner!.email)).accessToken;
    admin = (await loginPlatformAdmin(app, (await createPlatformAdmin(db)).email)).accessToken;
    proId = (await db.plan.findUniqueOrThrow({ where: { code: 'pro' } })).id;
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });

  it('enforces plan modules and limits, with per-tenant overrides', async () => {
    const me = await request(server).get(`${API}/auth/me`).set(as('s.owner')).expect(200);
    expect(me.body.plan).toMatchObject({ code: 'starter', status: 'active', usable: true });
    expect(me.body.plan.modules).toContain('module.reports');
    expect(me.body.plan.modules).not.toContain('module.pos');

    const branch = starter.branches[0]!.id;
    const pay = await request(server)
      .get(`${API}/branches/${branch}/payments?date=${today}`)
      .set(as('s.owner'))
      .expect(403);
    expect(pay.body.details).toMatchObject({ code: 'module_not_in_plan', module: 'module.pos' });
    await request(server).get(`${API}/branches/${branch}/stock`).set(as('s.owner')).expect(403);
    await request(server)
      .get(`${API}/reports/financial?from=${today}&to=${today}`)
      .set(as('s.owner'))
      .expect(200);

    // Platform lowers the table limit for this tenant only.
    await request(server)
      .patch(`${API}/platform/tenants/${starter.tenantId}/subscription`)
      .set(bearer(admin))
      .send({ featureOverrides: { 'limit.tables': 1 }, reason: 'Pilot sınırı' })
      .expect(200);
    const table = (n: number) =>
      request(server)
        .post(`${API}/branches/${branch}/tables`)
        .set(as('s.owner'))
        .send({ number: n, capacity: 4, areaId: null, posX: 0, posY: 0, width: 2, height: 2 });
    await table(1).expect(201);
    const over = await table(2).expect(403);
    expect(over.body.details).toMatchObject({
      code: 'plan_limit_reached',
      key: 'limit.tables',
      limit: 1,
    });
    const overview = await request(server)
      .get(`${API}/subscription`)
      .set(as('s.owner'))
      .expect(200);
    expect(overview.body.usage.tables).toEqual({ used: 1, limit: 1 });
    expect(overview.body.subscription.featureOverrides).toEqual({ 'limit.tables': 1 });
    // null removes the override again (plan value 20).
    await request(server)
      .patch(`${API}/platform/tenants/${starter.tenantId}/subscription`)
      .set(bearer(admin))
      .send({ featureOverrides: { 'limit.tables': null }, reason: 'Pilot bitti' })
      .expect(200);
    await table(2).expect(201);
  });

  it('lets the owner request a plan change that the platform approves', async () => {
    await request(server)
      .post(`${API}/subscription/change-requests`)
      .set(as('s.manager'))
      .send({ planId: proId, billingCycle: 'yearly' })
      .expect(403);
    const req = await request(server)
      .post(`${API}/subscription/change-requests`)
      .set(as('s.owner'))
      .send({ planId: proId, billingCycle: 'yearly', note: 'Kasa ve stok lazım' })
      .expect(201);
    const pending = req.body.requests[0];
    expect(pending).toMatchObject({
      status: 'pending',
      billingCycle: 'yearly',
      plan: { code: 'pro' },
    });
    await request(server)
      .post(`${API}/subscription/change-requests`)
      .set(as('s.owner'))
      .send({ planId: proId, billingCycle: 'monthly' })
      .expect(409);
    // Another tenant can neither see nor cancel it; tenants cannot reach platform endpoints.
    await request(server)
      .post(`${API}/subscription/change-requests/${pending.id}/cancel`)
      .set(as('o.owner'))
      .expect(404);
    await request(server)
      .post(`${API}/platform/change-requests/${pending.id}/decision`)
      .set(as('s.owner'))
      .send({ approve: true })
      .expect(403);

    const list = await request(server)
      .get(`${API}/platform/subscriptions?pending=true`)
      .set(bearer(admin))
      .expect(200);
    expect(
      list.body.find((r: { tenant: { id: string } }) => r.tenant.id === starter.tenantId),
    ).toBeTruthy();

    await request(server)
      .post(`${API}/platform/change-requests/${pending.id}/decision`)
      .set(bearer(admin))
      .send({ approve: true, note: 'Hoş geldiniz' })
      .expect(200);
    await request(server)
      .post(`${API}/platform/change-requests/${pending.id}/decision`)
      .set(bearer(admin))
      .send({ approve: false })
      .expect(409);

    const me = await request(server).get(`${API}/auth/me`).set(as('s.owner')).expect(200);
    expect(me.body.plan).toMatchObject({ code: 'pro' });
    expect(me.body.plan.modules).toContain('module.pos');
    await request(server)
      .get(`${API}/branches/${starter.branches[0]!.id}/payments?date=${today}`)
      .set(as('s.owner'))
      .expect(200);
    expect((await subOf(starter.tenantId)).billingCycle).toBe('yearly');
    const note = await db.notification.findFirst({
      where: { userId: starter.users.owner!.id, title: { contains: 'Pro' } },
    });
    expect(note).toBeTruthy();
  });

  it('moves subscriptions through past due, expiry and scheduled cancellation', async () => {
    const subs = app.get(SubscriptionsService);
    const sub = await subOf(other.tenantId);
    // Period ended an hour ago → past_due (still usable during the grace period).
    await db.subscription.update({
      where: { id: sub.id },
      data: { currentPeriodEnd: new Date(Date.now() - 3600_000) },
    });
    await subs.sweep(new Date());
    expect((await subOf(other.tenantId)).status).toBe('past_due');
    let me = await request(server).get(`${API}/auth/me`).set(as('o.owner')).expect(200);
    expect(me.body.plan).toMatchObject({ status: 'past_due', usable: true });

    // Grace period over → expired: gated modules close, core screens stay.
    await db.subscription.update({
      where: { id: sub.id },
      data: { currentPeriodEnd: new Date(Date.now() - 8 * DAY) },
    });
    await subs.sweep(new Date());
    expect((await subOf(other.tenantId)).status).toBe('expired');
    me = await request(server).get(`${API}/auth/me`).set(as('o.owner')).expect(200);
    expect(me.body.plan).toMatchObject({ status: 'expired', usable: false, modules: [] });
    const blocked = await request(server)
      .get(`${API}/reports/financial?from=${today}&to=${today}`)
      .set(as('o.owner'))
      .expect(403);
    expect(blocked.body.details.code).toBe('subscription_required');
    await request(server)
      .get(`${API}/branches/${other.branches[0]!.id}/floor-plan`)
      .set(as('o.owner'))
      .expect(200);
    expect(
      await db.notification.count({
        where: { userId: other.users.owner!.id, type: 'subscription_expiring' },
      }),
    ).toBe(2);

    // A manually recorded payment (bank transfer) reactivates and extends the subscription.
    const start = new Date();
    const end = new Date(start.getTime() + 30 * DAY);
    const created = await request(server)
      .post(`${API}/platform/tenants/${other.tenantId}/invoices`)
      .set(bearer(admin))
      .send({
        periodStart: start.toISOString(),
        periodEnd: end.toISOString(),
        subtotalMinor: 100000,
        taxRatePercent: 20,
      })
      .expect(201);
    const invoice = created.body.invoices[0];
    expect(invoice).toMatchObject({
      status: 'open',
      subtotalMinor: 100000,
      taxMinor: 20000,
      totalMinor: 120000,
    });
    expect(invoice.number).toMatch(/^CSM-\d{4}-\d{6}$/);
    await request(server)
      .post(`${API}/platform/invoices/${invoice.id}/paid`)
      .set(bearer(admin))
      .send({ paymentMethod: 'bank_transfer', reference: 'EFT-123' })
      .expect(200);
    await request(server)
      .post(`${API}/platform/invoices/${invoice.id}/paid`)
      .set(bearer(admin))
      .send({ paymentMethod: 'bank_transfer', reference: 'EFT-123' })
      .expect(409);
    const after = await subOf(other.tenantId);
    expect(after.status).toBe('active');
    expect(after.currentPeriodEnd.toISOString()).toBe(end.toISOString());
    await expect(db.subscriptionInvoice.delete({ where: { id: invoice.id } })).rejects.toThrow();
    const ov = await request(server).get(`${API}/subscription`).set(as('o.owner')).expect(200);
    expect(ov.body.invoices[0]).toMatchObject({ status: 'paid', paymentMethod: 'bank_transfer' });

    // Owner stops renewal → canceled at period end.
    await request(server)
      .post(`${API}/subscription/renewal`)
      .set(as('o.owner'))
      .send({ cancelAtPeriodEnd: true })
      .expect(200);
    await db.subscription.update({
      where: { id: after.id },
      data: { currentPeriodEnd: new Date(Date.now() - 1000) },
    });
    await subs.sweep(new Date());
    const final = await subOf(other.tenantId);
    expect(final.status).toBe('canceled');
    expect(final.canceledAt).toBeTruthy();
  });

  it('summarises recurring revenue for the platform only', async () => {
    const s = await request(server)
      .get(`${API}/platform/billing/summary`)
      .set(bearer(admin))
      .expect(200);
    expect(s.body).toHaveProperty('mrrMinor');
    expect(s.body.byStatus).toHaveProperty('active');
    await request(server).get(`${API}/platform/billing/summary`).set(as('s.owner')).expect(403);
    await request(server).get(`${API}/platform/subscriptions`).set(as('s.owner')).expect(403);
  });
});
