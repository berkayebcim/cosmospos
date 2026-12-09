import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  API,
  bearer,
  createPlatformAdmin,
  createTenant,
  freshIp,
  login,
  loginPlatformAdmin,
  PASSWORD,
  runId,
  type TenantFixture,
} from './fixtures.js';
import { createTestApp, createTestPrisma, testAppDatabaseUrl } from './helpers.js';

describe('Tenant isolation, RBAC and plan limits (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture; // pro plan, two branches
  let b: TenantFixture; // starter plan, one branch
  const tokens: Record<string, string> = {};
  let roleIds: Map<string, string>;

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: {
        owner: { role: 'owner' },
        owner2: { role: 'owner' },
        manager: { role: 'manager' },
        bm: { role: 'branch_manager', branch: 0 },
        waiter: { role: 'waiter', branch: 0 },
        waiter2: { role: 'waiter', branch: 1 },
      },
    });
    b = await createTenant(db, {
      plan: 'starter',
      branches: 1,
      users: { owner: { role: 'owner' } },
    });
    for (const [key, user] of Object.entries(a.users)) {
      tokens[`a.${key}`] = (await login(app, user.email)).accessToken;
    }
    tokens['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
    roleIds = new Map(
      (await db.role.findMany({ where: { tenantId: null } })).map((r) => [r.key, r.id]),
    );
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });

  describe('row level security (runtime database role)', () => {
    it('hides every tenant row without a tenant context and isolates tenants', async () => {
      const client = new pg.Client({ connectionString: testAppDatabaseUrl() });
      await client.connect();
      try {
        const none = await client.query('SELECT count(*)::int AS n FROM branches');
        expect(none.rows[0].n).toBe(0);

        await client.query('BEGIN');
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [a.tenantId]);
        const own = await client.query('SELECT tenant_id FROM branches');
        expect(own.rows.length).toBe(2);
        expect(own.rows.every((r) => r.tenant_id === a.tenantId)).toBe(true);
        const other = await client.query(
          'SELECT count(*)::int AS n FROM users WHERE tenant_id = $1',
          [b.tenantId],
        );
        expect(other.rows[0].n).toBe(0);
        await expect(
          client.query(
            "INSERT INTO branches (id, tenant_id, name, slug, updated_at) VALUES (gen_random_uuid(), $1, 'x', 'x', now())",
            [b.tenantId],
          ),
        ).rejects.toThrow(/row-level security/);
        await client.query('ROLLBACK');

        await expect(client.query('SELECT * FROM _prisma_migrations')).rejects.toThrow(
          /permission denied/,
        );
      } finally {
        await client.end();
      }
    });
  });

  describe('cross-tenant access through the API', () => {
    it('returns 404 for another tenant’s branch and never lists it', async () => {
      const foreign = b.branches[0]!.id;
      await request(server)
        .get(`${API}/branches/${foreign}`)
        .set(bearer(tokens['a.owner']!))
        .expect(404);
      await request(server)
        .patch(`${API}/branches/${foreign}`)
        .set(bearer(tokens['a.owner']!))
        .send({ name: 'Hijacked' })
        .expect(404);
      const list = await request(server)
        .get(`${API}/branches`)
        .set(bearer(tokens['a.owner']!))
        .expect(200);
      expect(list.body.map((x: { id: string }) => x.id).sort()).toEqual(
        a.branches.map((x) => x.id).sort(),
      );
      const unchanged = await db.branch.findUniqueOrThrow({ where: { id: foreign } });
      expect(unchanged.name).not.toBe('Hijacked');
    });

    it('cannot manage, list or reset another tenant’s users', async () => {
      const users = await request(server)
        .get(`${API}/users`)
        .set(bearer(tokens['a.owner']!))
        .expect(200);
      expect(users.body.some((u: { id: string }) => u.id === b.users.owner!.id)).toBe(false);
      await request(server)
        .patch(`${API}/users/${b.users.owner!.id}`)
        .set(bearer(tokens['a.owner']!))
        .send({ status: 'disabled' })
        .expect(404);
      await request(server)
        .post(`${API}/users/${b.users.owner!.id}/password-reset-link`)
        .set(bearer(tokens['a.owner']!))
        .expect(404);
    });

    it('rejects assigning a branch from another tenant', async () => {
      await request(server)
        .post(`${API}/users/invitations`)
        .set(bearer(tokens['a.owner']!))
        .send({
          email: `cross-${runId()}@test.cosmospos.local`,
          fullName: 'Cross Tenant',
          assignments: [{ roleId: roleIds.get('waiter'), branchId: b.branches[0]!.id }],
        })
        .expect(400);
    });
  });

  describe('permissions', () => {
    it('waiter cannot create branches (403)', async () => {
      await request(server)
        .post(`${API}/branches`)
        .set(bearer(tokens['a.waiter']!))
        .send({ name: 'Yeni', slug: `yeni-${runId()}` })
        .expect(403);
    });

    it('branch manager only sees and accesses their own branch', async () => {
      const list = await request(server)
        .get(`${API}/branches`)
        .set(bearer(tokens['a.bm']!))
        .expect(200);
      expect(list.body.map((x: { id: string }) => x.id)).toEqual([a.branches[0]!.id]);
      await request(server)
        .get(`${API}/branches/${a.branches[1]!.id}`)
        .set(bearer(tokens['a.bm']!))
        .expect(404);
      const users = await request(server)
        .get(`${API}/users`)
        .set(bearer(tokens['a.bm']!))
        .expect(200);
      const ids = users.body.map((u: { id: string }) => u.id);
      expect(ids).toContain(a.users.waiter!.id);
      expect(ids).not.toContain(a.users.waiter2!.id);
      expect(ids).not.toContain(a.users.owner!.id);
    });

    it('branch manager can invite a waiter to their branch, not elsewhere, not a manager', async () => {
      const ok = await request(server)
        .post(`${API}/users/invitations`)
        .set(bearer(tokens['a.bm']!))
        .send({
          email: `bm-invite-${runId()}@test.cosmospos.local`,
          fullName: 'Yeni Garson',
          assignments: [{ roleId: roleIds.get('waiter'), branchId: a.branches[0]!.id }],
        })
        .expect(201);
      expect(ok.body.invitation.url).toContain('#token=');
      await request(server)
        .post(`${API}/users/invitations`)
        .set(bearer(tokens['a.bm']!))
        .send({
          email: `bm-invite-${runId()}@test.cosmospos.local`,
          fullName: 'Başka Şube',
          assignments: [{ roleId: roleIds.get('waiter'), branchId: a.branches[1]!.id }],
        })
        .expect(400);
      const escalation = await request(server)
        .post(`${API}/users/invitations`)
        .set(bearer(tokens['a.bm']!))
        .send({
          email: `bm-invite-${runId()}@test.cosmospos.local`,
          fullName: 'Müdür Adayı',
          assignments: [{ roleId: roleIds.get('manager'), branchId: a.branches[0]!.id }],
        })
        .expect(403);
      expect(escalation.body.details.code).toBe('privilege_escalation');
    });

    it('manager cannot grant the owner role or touch an owner', async () => {
      await request(server)
        .post(`${API}/users/invitations`)
        .set(bearer(tokens['a.manager']!))
        .send({
          email: `mgr-${runId()}@test.cosmospos.local`,
          fullName: 'Sahip Adayı',
          assignments: [{ roleId: roleIds.get('owner'), branchId: null }],
        })
        .expect(403);
      await request(server)
        .patch(`${API}/users/${a.users.owner!.id}`)
        .set(bearer(tokens['a.manager']!))
        .send({ status: 'disabled' })
        .expect(403);
      await request(server)
        .post(`${API}/users/${a.users.owner!.id}/password-reset-link`)
        .set(bearer(tokens['a.manager']!))
        .expect(403);
    });

    it('platform roles are never assignable or visible to tenants', async () => {
      await request(server)
        .post(`${API}/users/invitations`)
        .set(bearer(tokens['a.owner']!))
        .send({
          email: `plat-${runId()}@test.cosmospos.local`,
          fullName: 'Platform Adayı',
          assignments: [{ roleId: roleIds.get('platform_admin'), branchId: null }],
        })
        .expect(400);
      const roles = await request(server)
        .get(`${API}/roles`)
        .set(bearer(tokens['a.owner']!))
        .expect(200);
      expect(roles.body.some((r: { key: string }) => r.key === 'platform_admin')).toBe(false);
      await request(server)
        .get(`${API}/platform/tenants`)
        .set(bearer(tokens['a.owner']!))
        .expect(403);
    });

    it('disabling a user ends their sessions immediately; self-changes are refused', async () => {
      const victim = await login(app, a.users.waiter2!.email);
      await request(server)
        .patch(`${API}/users/${a.users.owner!.id}`)
        .set(bearer(tokens['a.owner']!))
        .send({ status: 'disabled' })
        .expect(403);
      await request(server)
        .patch(`${API}/users/${a.users.waiter2!.id}`)
        .set(bearer(tokens['a.owner']!))
        .send({ status: 'disabled' })
        .expect(200);
      await request(server).get(`${API}/auth/me`).set(bearer(victim.accessToken)).expect(401);
      await request(server)
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', freshIp())
        .send({ email: a.users.waiter2!.email, password: PASSWORD })
        .expect(401);
    });

    it('keeps at least one active owner', async () => {
      // owner disables owner2: allowed (owner remains)...
      await request(server)
        .put(`${API}/users/${a.users.owner2!.id}/roles`)
        .set(bearer(tokens['a.owner']!))
        .send({ assignments: [{ roleId: roleIds.get('manager'), branchId: null }] })
        .expect(200);
      // ...but owner2 (now manager) cannot remove the last owner.
      const fresh = await login(app, a.users.owner2!.email);
      await request(server)
        .put(`${API}/users/${a.users.owner!.id}/roles`)
        .set(bearer(fresh.accessToken))
        .send({ assignments: [{ roleId: roleIds.get('manager'), branchId: null }] })
        .expect(403);
      expect(
        await db.userRole.count({
          where: { userId: a.users.owner!.id, roleId: roleIds.get('owner')!, branchId: null },
        }),
      ).toBe(1);
    });

    it('custom roles: only from permissions you hold, only with role.manage', async () => {
      const key = `kasa_yardimci_${runId()}`;
      const created = await request(server)
        .post(`${API}/roles`)
        .set(bearer(tokens['a.owner']!))
        .send({ key, name: 'Kasa Yardımcısı', permissions: ['check.view', 'payment.view'] })
        .expect(201);
      expect(created.body.permissions).toEqual(['check.view', 'payment.view']);
      await request(server)
        .post(`${API}/roles`)
        .set(bearer(tokens['a.manager']!))
        .send({ key: `x_${runId()}`, name: 'X', permissions: ['check.view'] })
        .expect(403);
      await request(server)
        .post(`${API}/roles`)
        .set(bearer(tokens['a.owner']!))
        .send({ key: `y_${runId()}`, name: 'Y', permissions: ['platform.tenants.manage'] })
        .expect(400);
      await request(server)
        .patch(`${API}/roles/${roleIds.get('waiter')}`)
        .set(bearer(tokens['a.owner']!))
        .send({ name: 'Renamed' })
        .expect(403);
      // Tenant B cannot see tenant A's custom role.
      const bRoles = await request(server)
        .get(`${API}/roles`)
        .set(bearer(tokens['b.owner']!))
        .expect(200);
      expect(bRoles.body.some((r: { key: string }) => r.key === key)).toBe(false);
      await request(server)
        .delete(`${API}/roles/${created.body.id}`)
        .set(bearer(tokens['b.owner']!))
        .expect(404);
      await request(server)
        .delete(`${API}/roles/${created.body.id}`)
        .set(bearer(tokens['a.owner']!))
        .expect(204);
    });
  });

  describe('plan limits and audit', () => {
    it('starter plan allows a single branch', async () => {
      const res = await request(server)
        .post(`${API}/branches`)
        .set(bearer(tokens['b.owner']!))
        .send({ name: 'İkinci Şube', slug: `ikinci-${runId()}` })
        .expect(403);
      expect(res.body.details).toMatchObject({
        code: 'plan_limit_reached',
        key: 'limit.branches',
        limit: 1,
      });
    });

    it('a per-tenant override lifts the limit', async () => {
      await db.subscription.updateMany({
        where: { tenantId: b.tenantId },
        data: { featureOverrides: { 'limit.branches': 2 } },
      });
      await request(server)
        .post(`${API}/branches`)
        .set(bearer(tokens['b.owner']!))
        .send({ name: 'İkinci Şube', slug: `ikinci-${runId()}` })
        .expect(201);
    });

    it('records audited changes, visible only to the tenant', async () => {
      const slug = `audit-${runId()}`;
      const created = await request(server)
        .post(`${API}/branches`)
        .set(bearer(tokens['a.owner']!))
        .send({ name: 'Denetim Şubesi', slug })
        .expect(201);
      // E-mail addresses are unique platform-wide, including other tenants.
      for (const email of [a.users.waiter!.email, b.users.owner!.email]) {
        await request(server)
          .post(`${API}/users/invitations`)
          .set(bearer(tokens['a.owner']!))
          .send({
            email,
            fullName: 'Kopya',
            assignments: [{ roleId: roleIds.get('waiter'), branchId: a.branches[0]!.id }],
          })
          .expect(409);
      }
      const logs = await request(server)
        .get(`${API}/audit-logs?entityType=branch`)
        .set(bearer(tokens['a.owner']!))
        .expect(200);
      expect(
        logs.body.items.some((l: { entityId: string }) => l.entityId === created.body.id),
      ).toBe(true);
      const foreign = await request(server)
        .get(`${API}/audit-logs?entityType=branch`)
        .set(bearer(tokens['b.owner']!))
        .expect(200);
      expect(
        foreign.body.items.some((l: { entityId: string }) => l.entityId === created.body.id),
      ).toBe(false);
      await request(server).get(`${API}/audit-logs`).set(bearer(tokens['a.waiter']!)).expect(403);
    });
  });

  describe('staff PIN', () => {
    it('sets a PIN, verifies it and locks after 5 failures', async () => {
      const employee = await db.employee.create({
        data: {
          tenantId: a.tenantId,
          branchId: a.branches[0]!.id,
          firstName: 'Pin',
          lastName: 'Test',
        },
      });
      await request(server)
        .put(`${API}/employees/${employee.id}/pin`)
        .set(bearer(tokens['a.waiter']!))
        .send({ pin: '4821' })
        .expect(403);
      await request(server)
        .put(`${API}/employees/${employee.id}/pin`)
        .set(bearer(tokens['a.bm']!))
        .send({ pin: '4821' })
        .expect(204);
      const stored = await db.employee.findUniqueOrThrow({ where: { id: employee.id } });
      expect(stored.pinHash).toMatch(/^\$argon2id\$/);

      const ok = await request(server)
        .post(`${API}/employees/pin/verify`)
        .set(bearer(tokens['a.waiter']!))
        .send({ employeeId: employee.id, pin: '4821' })
        .expect(200);
      expect(ok.body.fullName).toBe('Pin Test');
      // Another tenant cannot even see the employee.
      await request(server)
        .post(`${API}/employees/pin/verify`)
        .set(bearer(tokens['b.owner']!))
        .send({ employeeId: employee.id, pin: '4821' })
        .expect(404);
      for (let i = 0; i < 5; i++) {
        await request(server)
          .post(`${API}/employees/pin/verify`)
          .set(bearer(tokens['a.waiter']!))
          .send({ employeeId: employee.id, pin: '0000' })
          .expect(401);
      }
      await request(server)
        .post(`${API}/employees/pin/verify`)
        .set(bearer(tokens['a.waiter']!))
        .send({ employeeId: employee.id, pin: '4821' })
        .expect(401);
    });
  });

  describe('platform administration', () => {
    it('creates a tenant with trial, branch and owner invitation; suspension blocks access', async () => {
      const admin = await createPlatformAdmin(db);
      const { accessToken } = await loginPlatformAdmin(app, admin.email);
      // Platform admins have no tenant scope.
      await request(server).get(`${API}/branches`).set(bearer(accessToken)).expect(403);

      const id = runId();
      const created = await request(server)
        .post(`${API}/platform/tenants`)
        .set(bearer(accessToken))
        .send({
          name: `Platform Test ${id}`,
          slug: `platform-${id}`,
          planCode: 'starter',
          owner: { email: `owner-${id}@test.cosmospos.local`, fullName: 'Yeni Sahip' },
          branch: { name: 'Merkez', slug: 'merkez' },
        })
        .expect(201);
      expect(created.body.tenant.status).toBe('trial');
      const sub = await db.subscription.findFirstOrThrow({
        where: { tenantId: created.body.tenant.id },
      });
      expect(sub.status).toBe('trialing');

      const token = created.body.invitation.url.split('#token=')[1];
      await request(server)
        .post(`${API}/auth/invitations/accept`)
        .send({ token, password: PASSWORD })
        .expect(204);
      const owner = await login(app, `owner-${id}@test.cosmospos.local`);
      await request(server).get(`${API}/branches`).set(bearer(owner.accessToken)).expect(200);

      await request(server)
        .post(`${API}/platform/tenants/${created.body.tenant.id}/suspend`)
        .set(bearer(accessToken))
        .send({ reason: 'Ödeme alınamadı (test)' })
        .expect(200);
      await request(server).get(`${API}/branches`).set(bearer(owner.accessToken)).expect(401);
      const blocked = await request(server)
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', freshIp())
        .send({ email: `owner-${id}@test.cosmospos.local`, password: PASSWORD })
        .expect(403);
      expect(blocked.body.message).toMatch(/askıya/);

      await request(server)
        .post(`${API}/platform/tenants/${created.body.tenant.id}/reactivate`)
        .set(bearer(accessToken))
        .expect(200);
      await login(app, `owner-${id}@test.cosmospos.local`);

      const list = await request(server)
        .get(`${API}/platform/tenants`)
        .query({ search: `platform-${id}` })
        .set(bearer(accessToken))
        .expect(200);
      expect(list.body.items.some((x: { id: string }) => x.id === created.body.tenant.id)).toBe(
        true,
      );

      await request(server)
        .post(`${API}/platform/tenants`)
        .set(bearer(accessToken))
        .send({
          name: 'Duplicate',
          slug: `platform-${id}`,
          planCode: 'starter',
          owner: { email: `dup-${id}@test.cosmospos.local`, fullName: 'Dup' },
          branch: { name: 'Merkez', slug: 'merkez' },
        })
        .expect(409);
    });
  });
});
