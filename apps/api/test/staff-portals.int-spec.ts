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

/**
 * One login screen: the account's duty decides what it opens. Managers create
 * waiter / kitchen profiles with a username and a password.
 */
describe('Staff profiles and duty-based sessions (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  let managerToken = '';
  const roles: Record<string, string> = {};
  const unique = (name: string) => `${name}.${Math.random().toString(36).slice(2, 8)}`;
  const STAFF_PASSWORD = 'mavi-masa-sicak-corba-77';

  const me = async (token: string) =>
    (await request(server).get(`${API}/auth/me`).set(bearer(token)).expect(200)).body as {
      portal: string;
      permissions: string[];
      user: { email: string | null; username: string | null };
    };
  const create = (token: string, body: Record<string, unknown>) =>
    request(server).post(`${API}/users/staff-accounts`).set(bearer(token)).send(body);
  const signIn = (loginName: string, password: string) =>
    request(server)
      .post(`${API}/auth/login`)
      .set('X-Forwarded-For', freshIp())
      .send({ login: loginName, password });

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: {
        owner: { role: 'owner' },
        manager: { role: 'manager' },
        waiter: { role: 'waiter', branch: 0 },
        cook: { role: 'kitchen_staff', branch: 0 },
      },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    managerToken = (await login(app, a.users.manager!.email)).accessToken;
    const list = (await request(server).get(`${API}/roles`).set(bearer(managerToken)).expect(200))
      .body as { id: string; key: string }[];
    for (const r of list) roles[r.key] = r.id;
  });
  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('opens only the waiter or kitchen screen for staff accounts, the panel for others', async () => {
    const waiter = await me((await login(app, a.users.waiter!.email)).accessToken);
    expect(waiter.portal).toBe('waiter');
    expect(waiter.permissions).toContain('service.view');
    expect(waiter.permissions).not.toContain('kitchen.view');

    const cook = await me((await login(app, a.users.cook!.email)).accessToken);
    expect(cook.portal).toBe('kitchen');
    expect(cook.permissions).toContain('kitchen.view');
    expect(cook.permissions).not.toContain('service.view');

    const owner = await me((await login(app, a.users.owner!.email)).accessToken);
    expect(owner.portal).toBe('management');
    expect(owner.permissions).toContain('report.financial');
  });

  it('lets a manager create a waiter profile that signs in with its username', async () => {
    const username = unique('ayse.garson');
    const res = await create(managerToken, {
      fullName: 'Ayşe Garson',
      username: username.toUpperCase(),
      password: STAFF_PASSWORD,
      assignments: [{ roleId: roles.waiter, branchId: a.branches[0]!.id }],
    }).expect(201);
    expect(res.body).toMatchObject({ username, email: null, status: 'active' });
    expect(JSON.stringify(res.body)).not.toContain(STAFF_PASSWORD);

    const ok = await signIn(username, STAFF_PASSWORD).expect(200);
    const profile = await me(ok.body.accessToken);
    expect(profile.portal).toBe('waiter');
    expect(profile.user).toMatchObject({ username, email: null });
    // Its own screen only.
    await request(server)
      .get(`${API}/reports/financial`)
      .set(bearer(ok.body.accessToken))
      .expect(403);
    await request(server).get(`${API}/users`).set(bearer(ok.body.accessToken)).expect(403);

    const wrong = await signIn(username, 'yanlis-sifre-1234').expect(401);
    const unknown = await signIn(unique('yok.boyle'), 'yanlis-sifre-1234').expect(401);
    expect(wrong.body.message).toBe(unknown.body.message);

    const audit = await db.auditLog.findFirst({
      where: { action: 'user.staff_account_created', entityId: res.body.id },
    });
    expect(JSON.stringify(audit?.after)).not.toContain(STAFF_PASSWORD);
  });

  it('creates kitchen profiles and keeps usernames unique across businesses', async () => {
    const username = unique('mehmet.mutfak');
    await create(managerToken, {
      fullName: 'Mehmet Mutfak',
      username,
      password: STAFF_PASSWORD,
      assignments: [{ roleId: roles.kitchen_staff, branchId: a.branches[0]!.id }],
    }).expect(201);
    const session = await login(app, username, STAFF_PASSWORD);
    expect((await me(session.accessToken)).portal).toBe('kitchen');

    const otherOwner = (await login(app, b.users.owner!.email)).accessToken;
    await create(otherOwner, {
      fullName: 'Başka',
      username,
      password: STAFF_PASSWORD,
      assignments: [{ roleId: roles.waiter, branchId: b.branches[0]!.id }],
    }).expect(409);
  });

  it('validates the profile and the grant rules', async () => {
    const base = {
      fullName: 'Deneme',
      password: STAFF_PASSWORD,
      assignments: [{ roleId: roles.waiter, branchId: a.branches[0]!.id }],
    };
    await create(managerToken, { ...base, username: 'ş' }).expect(400);
    await create(managerToken, { ...base, username: unique('kisa'), password: '123456' }).expect(
      400,
    );
    // Even the owner cannot hand over an owner account with a password.
    const ownerToken = (await login(app, a.users.owner!.email)).accessToken;
    await create(ownerToken, {
      ...base,
      username: unique('sahip'),
      assignments: [{ roleId: roles.owner, branchId: null }],
    }).expect(400);
    const waiterToken = (await login(app, a.users.waiter!.email)).accessToken;
    await create(waiterToken, { ...base, username: unique('izinsiz') }).expect(403);
  });

  it('lets the manager set a new password, signing the profile out', async () => {
    const username = unique('can.garson');
    const created = await create(managerToken, {
      fullName: 'Can Garson',
      username,
      password: STAFF_PASSWORD,
      assignments: [{ roleId: roles.waiter, branchId: a.branches[0]!.id }],
    }).expect(201);
    const old = await login(app, username, STAFF_PASSWORD);

    const next = 'yesil-zeytin-sabah-kahvesi-9';
    await request(server)
      .put(`${API}/users/${created.body.id}/password`)
      .set(bearer(managerToken))
      .send({ password: next })
      .expect(200);
    await signIn(username, STAFF_PASSWORD).expect(401);
    await signIn(username, next).expect(200);
    await request(server)
      .post(`${API}/auth/refresh`)
      .set(cookieRequest(old.refreshToken))
      .expect(401);

    // E-mail accounts use reset links instead.
    await request(server)
      .put(`${API}/users/${a.users.waiter!.id}/password`)
      .set(bearer(managerToken))
      .send({ password: next })
      .expect(400);
  });

  it('opens or links a staff card with the profile and counts cards', async () => {
    const branchId = a.branches[0]!.id;
    const before = (
      await request(server)
        .get(`${API}/employees/summary?branchId=${branchId}`)
        .set(bearer(managerToken))
        .expect(200)
    ).body as { active: number; withAccount: number; withoutAccount: number };

    // A new card opened together with the profile.
    const withCard = await create(managerToken, {
      fullName: 'Zeynep Ak Yıldız',
      username: unique('zeynep.mutfak'),
      password: STAFF_PASSWORD,
      phone: '+90 532 000 00 00',
      createEmployeeCard: true,
      assignments: [{ roleId: roles.kitchen_staff, branchId }],
    }).expect(201);
    expect(withCard.body.employee).toMatchObject({ isActive: true });
    const card = await db.employee.findUniqueOrThrow({ where: { id: withCard.body.employee.id } });
    expect(card).toMatchObject({
      firstName: 'Zeynep Ak',
      lastName: 'Yıldız',
      branchId,
      userId: withCard.body.id,
    });

    // An existing card without an account gets linked.
    const existing = await request(server)
      .post(`${API}/employees`)
      .set(bearer(managerToken))
      .send({ branchId, firstName: 'Ali', lastName: 'Kaya', position: 'Garson' })
      .expect(201);
    const after = (
      await request(server)
        .get(`${API}/employees/summary?branchId=${branchId}`)
        .set(bearer(managerToken))
        .expect(200)
    ).body as { active: number; withAccount: number; withoutAccount: number };
    expect(after.active).toBe(before.active + 2);
    expect(after.withAccount).toBe(before.withAccount + 1);
    expect(after.withoutAccount).toBe(before.withoutAccount + 1);

    const without = (
      await request(server)
        .get(`${API}/employees?account=without&branchId=${branchId}`)
        .set(bearer(managerToken))
        .expect(200)
    ).body as { items: { id: string }[] };
    expect(without.items.map((e) => e.id)).toContain(existing.body.id);

    const linked = await create(managerToken, {
      fullName: 'Ali Kaya',
      username: unique('ali.garson'),
      password: STAFF_PASSWORD,
      employeeId: existing.body.id,
      assignments: [{ roleId: roles.waiter, branchId }],
    }).expect(201);
    expect(linked.body.employee.id).toBe(existing.body.id);
    // A card can carry only one account.
    await create(managerToken, {
      fullName: 'Ali Kaya',
      username: unique('ali.ikinci'),
      password: STAFF_PASSWORD,
      employeeId: existing.body.id,
      assignments: [{ roleId: roles.waiter, branchId }],
    }).expect(409);
    // Another business's card is not found.
    const foreign = await request(server)
      .post(`${API}/employees`)
      .set(bearer((await login(app, b.users.owner!.email)).accessToken))
      .send({ branchId: b.branches[0]!.id, firstName: 'Yabancı', lastName: 'Kart' })
      .expect(201);
    await create(managerToken, {
      fullName: 'Yabancı Kart',
      username: unique('yabanci'),
      password: STAFF_PASSWORD,
      employeeId: foreign.body.id,
      assignments: [{ roleId: roles.waiter, branchId }],
    }).expect(400);

    // One directory row per person: card and account merged, no duplicates.
    const directory = (
      await request(server).get(`${API}/employees/directory`).set(bearer(managerToken)).expect(200)
    ).body as { id: string; employee: { id: string } | null; account: { id: string } | null }[];
    const ali = directory.filter(
      (r) => r.employee?.id === existing.body.id || r.account?.id === linked.body.id,
    );
    expect(ali).toHaveLength(1);
    expect(ali[0]).toMatchObject({
      id: existing.body.id,
      employee: { id: existing.body.id },
      account: { id: linked.body.id },
    });
    // An account without a card is its own row; another business's card is absent.
    const manager = directory.find((r) => r.account?.id === a.users.manager!.id);
    expect(manager).toBeDefined();
    expect(directory.some((r) => r.employee?.id === foreign.body.id)).toBe(false);
  });

  it('keeps the duty-based session across token refresh', async () => {
    const s = await login(app, a.users.waiter!.email, PASSWORD);
    const refreshed = await request(server)
      .post(`${API}/auth/refresh`)
      .set(cookieRequest(s.refreshToken))
      .expect(200);
    const after = await me(refreshed.body.accessToken);
    expect(after.portal).toBe('waiter');
    expect(after.permissions).not.toContain('report.financial');
  });
});
