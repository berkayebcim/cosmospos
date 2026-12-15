import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  API,
  bearer,
  createPlatformAdmin,
  createTenant,
  login,
  loginPlatformAdmin,
  runId,
  type TenantFixture,
} from './fixtures.js';
import { createTestApp, createTestPrisma, testAppDatabaseUrl } from './helpers.js';

const hours = (h: number) => h * 3_600_000;

describe('Phase 3 administration: staff, shifts, customers, settings, support access (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  let platformToken: string;

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: {
        owner: { role: 'owner' },
        manager: { role: 'manager' },
        bm: { role: 'branch_manager', branch: 0 },
        waiter: { role: 'waiter', branch: 0 },
        cashier: { role: 'cashier', branch: 0 },
      },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    for (const [key, user] of Object.entries(a.users)) {
      t[`a.${key}`] = (await login(app, user.email)).accessToken;
    }
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
    const admin = await createPlatformAdmin(db);
    platformToken = (await loginPlatformAdmin(app, admin.email)).accessToken;
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });

  const as = (key: string) => bearer(t[key]!);

  describe('employees', () => {
    let employeeId: string;

    it('creates, lists and isolates staff cards', async () => {
      const created = await request(server)
        .post(`${API}/employees`)
        .set(as('a.owner'))
        .send({
          branchId: a.branches[0]!.id,
          firstName: 'Ayşe',
          lastName: 'Yılmaz',
          position: 'Garson',
        })
        .expect(201);
      employeeId = created.body.id;
      expect(created.body).toMatchObject({
        hasPin: false,
        isActive: true,
        branch: { id: a.branches[0]!.id },
      });
      expect(created.body).not.toHaveProperty('pinHash');

      const list = await request(server)
        .get(`${API}/employees?search=ayş`)
        .set(as('a.owner'))
        .expect(200);
      expect(list.body.items.map((e: { id: string }) => e.id)).toContain(employeeId);

      await request(server).get(`${API}/employees/${employeeId}`).set(as('b.owner')).expect(404);
      const other = await request(server).get(`${API}/employees`).set(as('b.owner')).expect(200);
      expect(other.body.items.map((e: { id: string }) => e.id)).not.toContain(employeeId);
    });

    it('limits a branch manager to their own branch', async () => {
      await request(server)
        .post(`${API}/employees`)
        .set(as('a.bm'))
        .send({ branchId: a.branches[1]!.id, firstName: 'Ali', lastName: 'Kaya' })
        .expect(404);
      const other = await request(server)
        .post(`${API}/employees`)
        .set(as('a.owner'))
        .send({ branchId: a.branches[1]!.id, firstName: 'Veli', lastName: 'Demir' })
        .expect(201);
      await request(server).get(`${API}/employees/${other.body.id}`).set(as('a.bm')).expect(404);
      const list = await request(server).get(`${API}/employees`).set(as('a.bm')).expect(200);
      expect(
        list.body.items.every((e: { branchId: string }) => e.branchId === a.branches[0]!.id),
      ).toBe(true);
      await request(server).get(`${API}/employees`).set(as('a.waiter')).expect(403);
    });

    it('rejects linking another tenant’s account and double links', async () => {
      await request(server)
        .post(`${API}/employees`)
        .set(as('a.owner'))
        .send({
          branchId: a.branches[0]!.id,
          firstName: 'X',
          lastName: 'Y',
          userId: b.users.owner!.id,
        })
        .expect(400);
      await request(server)
        .patch(`${API}/employees/${employeeId}`)
        .set(as('a.owner'))
        .send({ userId: a.users.waiter!.id })
        .expect(200);
      await request(server)
        .post(`${API}/employees`)
        .set(as('a.owner'))
        .send({
          branchId: a.branches[0]!.id,
          firstName: 'Z',
          lastName: 'W',
          userId: a.users.waiter!.id,
        })
        .expect(409);
    });

    it('deactivation clears the PIN', async () => {
      await request(server)
        .put(`${API}/employees/${employeeId}/pin`)
        .set(as('a.owner'))
        .send({ pin: '4821' })
        .expect(204);
      expect(
        (await request(server).get(`${API}/employees/${employeeId}`).set(as('a.owner'))).body
          .hasPin,
      ).toBe(true);
      const res = await request(server)
        .patch(`${API}/employees/${employeeId}`)
        .set(as('a.owner'))
        .send({ terminatedAt: '2026-12-01' })
        .expect(200);
      expect(res.body).toMatchObject({
        isActive: false,
        hasPin: false,
        terminatedAt: '2026-12-01',
      });
      const audit = await db.auditLog.findFirst({
        where: { entityId: employeeId, action: 'employee.deactivated' },
      });
      expect(audit).not.toBeNull();
    });
  });

  describe('shifts', () => {
    let employeeId: string;

    beforeAll(async () => {
      const res = await request(server)
        .post(`${API}/employees`)
        .set(as('a.owner'))
        .send({ branchId: a.branches[0]!.id, firstName: 'Mehmet', lastName: 'Öz' })
        .expect(201);
      employeeId = res.body.id;
    });

    it('plans shifts, rejects overlaps and invalid ranges', async () => {
      const start = new Date(Date.now() + hours(48));
      const body = {
        employeeId,
        startsAt: start.toISOString(),
        endsAt: new Date(start.getTime() + hours(8)).toISOString(),
      };
      await request(server).post(`${API}/shifts`).set(as('a.bm')).send(body).expect(201);
      const overlap = {
        employeeId,
        startsAt: new Date(start.getTime() + hours(4)).toISOString(),
        endsAt: new Date(start.getTime() + hours(10)).toISOString(),
      };
      await request(server).post(`${API}/shifts`).set(as('a.bm')).send(overlap).expect(409);
      await request(server)
        .post(`${API}/shifts`)
        .set(as('a.bm'))
        .send({ ...body, endsAt: body.startsAt })
        .expect(400);

      const from = new Date(start.getTime() - hours(1)).toISOString();
      const to = new Date(start.getTime() + hours(24)).toISOString();
      const list = await request(server)
        .get(`${API}/shifts`)
        .query({ branchId: a.branches[0]!.id, from, to })
        .set(as('a.owner'))
        .expect(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0].employee.firstName).toBe('Mehmet');

      // Another tenant querying this branch sees nothing (tenant filter + RLS).
      const foreign = await request(server)
        .get(`${API}/shifts`)
        .query({ branchId: a.branches[0]!.id, from, to })
        .set(as('b.owner'))
        .expect(200);
      expect(foreign.body).toHaveLength(0);
      await request(server)
        .post(`${API}/shifts/${list.body[0].id}/cancel`)
        .set(as('b.owner'))
        .send({})
        .expect(404);
    });

    it('tracks attendance and guards transitions', async () => {
      const startsAt = new Date(Date.now() - 10 * 60_000).toISOString();
      const endsAt = new Date(Date.now() + hours(4)).toISOString();
      const shift = await request(server)
        .post(`${API}/shifts`)
        .set(as('a.owner'))
        .send({ employeeId, startsAt, endsAt })
        .expect(201);
      const id = shift.body.id;
      await request(server).post(`${API}/shifts/${id}/clock-out`).set(as('a.owner')).expect(400);
      const inRes = await request(server)
        .post(`${API}/shifts/${id}/clock-in`)
        .set(as('a.owner'))
        .expect(200);
      expect(inRes.body.status).toBe('active');
      await request(server)
        .patch(`${API}/shifts/${id}`)
        .set(as('a.owner'))
        .send({ note: 'x' })
        .expect(400);
      const out = await request(server)
        .post(`${API}/shifts/${id}/clock-out`)
        .set(as('a.owner'))
        .expect(200);
      expect(out.body.status).toBe('completed');
      expect(out.body.clockOutAt).toBeTruthy();
      await request(server)
        .post(`${API}/shifts/${id}/cancel`)
        .set(as('a.owner'))
        .send({})
        .expect(400);

      const future = await request(server)
        .post(`${API}/shifts`)
        .set(as('a.owner'))
        .send({
          employeeId,
          startsAt: new Date(Date.now() + hours(100)).toISOString(),
          endsAt: new Date(Date.now() + hours(106)).toISOString(),
        })
        .expect(201);
      await request(server)
        .post(`${API}/shifts/${future.body.id}/clock-in`)
        .set(as('a.owner'))
        .expect(400);
      const cancelled = await request(server)
        .post(`${API}/shifts/${future.body.id}/cancel`)
        .set(as('a.owner'))
        .send({ reason: 'Bayram' })
        .expect(200);
      expect(cancelled.body.status).toBe('cancelled');
      await request(server)
        .get(`${API}/shifts`)
        .query({ branchId: a.branches[0]!.id, from: startsAt, to: endsAt })
        .set(as('a.waiter'))
        .expect(403);
    });
  });

  describe('customers', () => {
    it('stores consent, searches, and anonymizes on erasure without personal data in the audit log', async () => {
      await request(server)
        .post(`${API}/customers`)
        .set(as('a.owner'))
        .send({ notes: 'yalnızca not' })
        .expect(400);
      const email = `musteri-${runId()}@example.com`;
      const created = await request(server)
        .post(`${API}/customers`)
        .set(as('a.owner'))
        .send({
          fullName: 'Zeynep Ak',
          email,
          phone: '+90 532 000 00 00',
          kvkkNoticeAccepted: true,
        })
        .expect(201);
      expect(created.body.kvkkNoticeAcceptedAt).toBeTruthy();
      expect(created.body.marketingConsentAt).toBeNull();
      const id = created.body.id;

      const found = await request(server)
        .get(`${API}/customers?search=zeynep`)
        .set(as('a.cashier'))
        .expect(200);
      expect(found.body.items.map((c: { id: string }) => c.id)).toContain(id);
      await request(server)
        .post(`${API}/customers`)
        .set(as('a.cashier'))
        .send({ fullName: 'X' })
        .expect(403);
      await request(server).get(`${API}/customers/${id}`).set(as('b.owner')).expect(404);

      const consent = await request(server)
        .patch(`${API}/customers/${id}`)
        .set(as('a.manager'))
        .send({ marketingConsent: true })
        .expect(200);
      expect(consent.body.marketingConsentAt).toBeTruthy();

      await request(server).delete(`${API}/customers/${id}`).set(as('a.owner')).expect(204);
      await request(server).get(`${API}/customers/${id}`).set(as('a.owner')).expect(404);
      const row = await db.customer.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({
        fullName: null,
        email: null,
        phone: null,
        marketingConsentAt: null,
      });
      const logs = await db.auditLog.findMany({ where: { entityId: id } });
      expect(logs.length).toBeGreaterThanOrEqual(3);
      expect(JSON.stringify(logs)).not.toContain(email);
      expect(JSON.stringify(logs)).not.toContain('Zeynep');
    });
  });

  describe('tenant settings', () => {
    it('reads usage and updates contact details with permission checks', async () => {
      const res = await request(server).get(`${API}/tenant`).set(as('a.waiter')).expect(200);
      expect(res.body).toMatchObject({ id: a.tenantId, usage: { branches: { used: 2 } } });
      await request(server)
        .patch(`${API}/tenant`)
        .set(as('a.waiter'))
        .send({ name: 'Yeni' })
        .expect(403);
      await request(server)
        .patch(`${API}/tenant`)
        .set(as('a.manager'))
        .send({ website: 'http://x.example' })
        .expect(400);
      const updated = await request(server)
        .patch(`${API}/tenant`)
        .set(as('a.manager'))
        .send({ contactEmail: 'iletisim@example.com', website: 'https://ornek.example' })
        .expect(200);
      expect(updated.body).toMatchObject({
        contactEmail: 'iletisim@example.com',
        website: 'https://ornek.example',
      });
      await request(server).get(`${API}/tenant`).set(bearer(platformToken)).expect(403);
    });

    it('row level security limits the tenants table to the current tenant', async () => {
      const client = new pg.Client({ connectionString: testAppDatabaseUrl() });
      await client.connect();
      try {
        await client.query('BEGIN');
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [a.tenantId]);
        const { rows } = await client.query<{ id: string }>('SELECT id FROM tenants');
        expect(rows.map((r) => r.id)).toEqual([a.tenantId]);
        await client.query('ROLLBACK');
        const none = await client.query('SELECT id FROM tenants');
        expect(none.rowCount).toBe(0);
      } finally {
        await client.end();
      }
    });

    it('accepts full branch settings and rejects malformed ones', async () => {
      await request(server)
        .patch(`${API}/branches/${a.branches[0]!.id}`)
        .set(as('a.owner'))
        .send({ taxNumber: '12' })
        .expect(400);
      const res = await request(server)
        .patch(`${API}/branches/${a.branches[0]!.id}`)
        .set(as('a.owner'))
        .send({
          taxOffice: 'Kadıköy',
          taxNumber: '1234567890',
          openingHours: {
            mon: [{ open: '09:00', close: '23:00' }],
            sat: [{ open: '18:00', close: '02:00' }],
          },
          requireKitchenAcceptance: false,
          stockDeduction: 'on_ready',
        })
        .expect(200);
      expect(res.body).toMatchObject({
        taxNumber: '1234567890',
        requireKitchenAcceptance: false,
        stockDeduction: 'on_ready',
      });
      expect(res.body.openingHours.sat[0].close).toBe('02:00');
    });
  });

  describe('support access (OI-27) and notifications', () => {
    let grantId: string;

    it('requires an approved grant before the platform can read tenant data', async () => {
      await request(server)
        .get(`${API}/platform/tenants/${a.tenantId}/support/overview`)
        .set(bearer(platformToken))
        .expect(403);
      const req = await request(server)
        .post(`${API}/platform/tenants/${a.tenantId}/support-access`)
        .set(bearer(platformToken))
        .send({ reason: 'Şube ayarlarında hata bildirimi incelemesi', durationHours: 24 })
        .expect(201);
      grantId = req.body.id;
      expect(req.body.state).toBe('requested');
      await request(server)
        .post(`${API}/platform/tenants/${a.tenantId}/support-access`)
        .set(bearer(platformToken))
        .send({ reason: 'İkinci talep denemesi yapılıyor', durationHours: 2 })
        .expect(409);
      await request(server)
        .get(`${API}/platform/tenants/${a.tenantId}/support/overview`)
        .set(bearer(platformToken))
        .expect(403);
      await request(server).get(`${API}/platform/support-access`).set(as('a.owner')).expect(403);
    });

    it('notifies tenant administrators', async () => {
      const res = await request(server)
        .get(`${API}/notifications?unreadOnly=true`)
        .set(as('a.owner'))
        .expect(200);
      const n = res.body.items.find(
        (x: { data: { grantId?: string } }) => x.data.grantId === grantId,
      );
      expect(n).toBeTruthy();
      expect(res.body.unread).toBeGreaterThanOrEqual(1);
      const waiter = await request(server)
        .get(`${API}/notifications`)
        .set(as('a.waiter'))
        .expect(200);
      expect(waiter.body.items).toHaveLength(0);
      await request(server)
        .post(`${API}/notifications/${n.id}/read`)
        .set(as('a.waiter'))
        .expect(404);
      await request(server)
        .post(`${API}/notifications/${n.id}/read`)
        .set(as('a.owner'))
        .expect(204);
      const all = await request(server)
        .post(`${API}/notifications/read-all`)
        .set(as('a.owner'))
        .expect(200);
      expect(all.body.updated).toBeGreaterThanOrEqual(0);
      const after = await request(server)
        .get(`${API}/notifications?unreadOnly=true`)
        .set(as('a.owner'))
        .expect(200);
      expect(after.body.unread).toBe(0);
    });

    it('only the tenant’s administrators decide, never longer than requested', async () => {
      await request(server)
        .post(`${API}/tenant/support-access/${grantId}/decision`)
        .set(as('b.owner'))
        .send({ approve: true })
        .expect(404);
      await request(server)
        .post(`${API}/tenant/support-access/${grantId}/decision`)
        .set(as('a.bm'))
        .send({ approve: true })
        .expect(403);
      await request(server)
        .post(`${API}/tenant/support-access/${grantId}/decision`)
        .set(as('a.owner'))
        .send({ approve: true, durationHours: 48 })
        .expect(400);
      const ok = await request(server)
        .post(`${API}/tenant/support-access/${grantId}/decision`)
        .set(as('a.owner'))
        .send({ approve: true, durationHours: 2, note: 'Sadece bugün' })
        .expect(200);
      expect(ok.body.state).toBe('active');
      const expiresIn = new Date(ok.body.expiresAt).getTime() - Date.now();
      expect(expiresIn).toBeGreaterThan(hours(1.9));
      expect(expiresIn).toBeLessThanOrEqual(hours(2));
    });

    it('grants read-only overview, audits each access, and stops after revocation', async () => {
      const res = await request(server)
        .get(`${API}/platform/tenants/${a.tenantId}/support/overview`)
        .set(bearer(platformToken))
        .expect(200);
      expect(res.body.branches).toHaveLength(2);
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash|mfaSecret/);
      const viewed = await db.auditLog.findFirst({
        where: { tenantId: a.tenantId, action: 'support_access.data_viewed', entityId: grantId },
      });
      expect(viewed).not.toBeNull();
      const tenantView = await request(server)
        .get(`${API}/audit-logs?action=support_access`)
        .set(as('a.owner'))
        .expect(200);
      expect(
        tenantView.body.items.some(
          (l: { action: string }) => l.action === 'support_access.data_viewed',
        ),
      ).toBe(true);

      await request(server)
        .get(`${API}/platform/tenants/${b.tenantId}/support/overview`)
        .set(bearer(platformToken))
        .expect(403);

      await request(server)
        .post(`${API}/tenant/support-access/${grantId}/revoke`)
        .set(as('a.owner'))
        .expect(200);
      await request(server)
        .get(`${API}/platform/tenants/${a.tenantId}/support/overview`)
        .set(bearer(platformToken))
        .expect(403);
      const list = await request(server)
        .get(`${API}/tenant/support-access`)
        .set(as('a.owner'))
        .expect(200);
      expect(list.body[0]).toMatchObject({ id: grantId, state: 'revoked' });
    });

    it('lets the platform withdraw a pending request', async () => {
      const req = await request(server)
        .post(`${API}/platform/tenants/${b.tenantId}/support-access`)
        .set(bearer(platformToken))
        .send({ reason: 'Menü içe aktarma sorunu incelemesi', durationHours: 4 })
        .expect(201);
      const res = await request(server)
        .post(`${API}/platform/support-access/${req.body.id}/cancel`)
        .set(bearer(platformToken))
        .expect(200);
      expect(res.body.state).toBe('cancelled');
      await request(server)
        .post(`${API}/tenant/support-access/${req.body.id}/decision`)
        .set(as('b.owner'))
        .send({ approve: true })
        .expect(400);
    });
  });

  describe('platform panel', () => {
    it('reports metrics only to the platform', async () => {
      const res = await request(server)
        .get(`${API}/platform/metrics`)
        .set(bearer(platformToken))
        .expect(200);
      expect(res.body.tenants.total).toBeGreaterThanOrEqual(2);
      expect(res.body.newTenantsByMonth).toHaveLength(12);
      expect(res.body.branches).toBeGreaterThanOrEqual(3);
      await request(server).get(`${API}/platform/metrics`).set(as('a.owner')).expect(403);
    });

    it('searches, shows, renames tenants and lists platform audit logs', async () => {
      const list = await request(server)
        .get(`${API}/platform/tenants`)
        .query({ search: a.slug })
        .set(bearer(platformToken))
        .expect(200);
      expect(list.body.total).toBe(1);
      expect(list.body.items[0]).toMatchObject({ id: a.tenantId, branchCount: 2 });

      const detail = await request(server)
        .get(`${API}/platform/tenants/${a.tenantId}`)
        .set(bearer(platformToken))
        .expect(200);
      expect(detail.body.owners.map((o: { email: string }) => o.email)).toContain(
        a.users.owner!.email,
      );
      expect(
        detail.body.platformActivity.some((x: { action: string }) =>
          x.action.startsWith('support_access.'),
        ),
      ).toBe(true);

      await request(server)
        .patch(`${API}/platform/tenants/${a.tenantId}`)
        .set(bearer(platformToken))
        .send({ legalName: 'Test Gıda A.Ş.' })
        .expect(200);
      const logs = await request(server)
        .get(`${API}/platform/audit-logs`)
        .query({ tenantId: a.tenantId, action: 'platform.' })
        .set(bearer(platformToken))
        .expect(200);
      expect(logs.body.items[0]).toMatchObject({
        action: 'platform.tenant_updated',
        tenant: { name: expect.any(String) },
      });
    });

    it('reissues an invitation only for owners who have not accepted', async () => {
      const id = runId();
      const created = await request(server)
        .post(`${API}/platform/tenants`)
        .set(bearer(platformToken))
        .send({
          name: `Yeni ${id}`,
          slug: `yeni-${id}`,
          planCode: 'starter',
          owner: { email: `sahip-${id}@test.cosmospos.local`, fullName: 'Yeni Sahip' },
          branch: { name: 'Merkez', slug: 'merkez' },
        })
        .expect(201);
      const link = await request(server)
        .post(
          `${API}/platform/tenants/${created.body.tenant.id}/owners/${created.body.owner.id}/invitation-link`,
        )
        .set(bearer(platformToken))
        .expect(200);
      expect(link.body.url).toContain('/accept-invite#token=');
      await request(server)
        .post(`${API}/platform/tenants/${a.tenantId}/owners/${a.users.owner!.id}/invitation-link`)
        .set(bearer(platformToken))
        .expect(400);
    });

    it('opens a package with the chosen trial, or without a trial', async () => {
      const create = async (extra: Record<string, unknown>, expected = 201) => {
        const id = runId();
        return request(server)
          .post(`${API}/platform/tenants`)
          .set(bearer(platformToken))
          .send({
            name: `Paket ${id}`,
            slug: `paket-${id}`,
            planCode: 'pro',
            owner: { email: `paket-${id}@test.cosmospos.local`, fullName: 'Paket Sahibi' },
            branch: { name: 'Merkez', slug: 'merkez' },
            ...extra,
          })
          .expect(expected);
      };
      const subOf = (tenantId: string) =>
        db.subscription.findFirstOrThrow({
          where: { tenantId },
          select: {
            status: true,
            billingCycle: true,
            trialEndsAt: true,
            currentPeriodStart: true,
            currentPeriodEnd: true,
            tenant: { select: { status: true } },
            plan: { select: { code: true, trialDays: true } },
          },
        });
      const days = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86_400_000);

      // Omitted: the package's own trial length.
      const byDefault = await subOf((await create({})).body.tenant.id);
      expect(byDefault).toMatchObject({ status: 'trialing', tenant: { status: 'trial' } });
      expect(days(byDefault.currentPeriodStart, byDefault.trialEndsAt!)).toBe(
        byDefault.plan.trialDays,
      );

      const thirty = await subOf((await create({ trialDays: 30 })).body.tenant.id);
      expect(thirty.status).toBe('trialing');
      expect(days(thirty.currentPeriodStart, thirty.trialEndsAt!)).toBe(30);

      // No trial: active right away for one billing period.
      const paid = await subOf(
        (await create({ trialDays: 0, billingCycle: 'yearly' })).body.tenant.id,
      );
      expect(paid).toMatchObject({
        status: 'active',
        billingCycle: 'yearly',
        trialEndsAt: null,
        tenant: { status: 'active' },
        plan: { code: 'pro' },
      });
      expect(days(paid.currentPeriodStart, paid.currentPeriodEnd)).toBeGreaterThanOrEqual(365);

      await create({ trialDays: 91 }, 400);
      await create({ trialDays: -1 }, 400);
    });
  });
});
