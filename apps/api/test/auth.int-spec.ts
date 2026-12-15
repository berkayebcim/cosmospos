import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { currentStep, totpAt } from '../src/security/totp.js';
import {
  API,
  bearer,
  cookieRequest,
  createPlatformAdmin,
  createTenant,
  freshIp,
  login,
  loginPlatformAdmin,
  PASSWORD,
  refreshCookieFrom,
  type TenantFixture,
} from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

describe('Authentication (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let t: TenantFixture;

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    t = await createTenant(db, {
      plan: 'pro',
      branches: 1,
      users: {
        owner: { role: 'owner' },
        waiter: { role: 'waiter', branch: 0 },
        locked: { role: 'waiter', branch: 0 },
        limited: { role: 'waiter', branch: 0 },
        changer: { role: 'cashier', branch: 0 },
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });

  describe('login', () => {
    it('issues an access token and an HttpOnly, SameSite=Strict, path-scoped refresh cookie', async () => {
      const res = await request(server)
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', freshIp())
        .send({ email: t.users.owner!.email.toUpperCase(), password: PASSWORD })
        .expect(200);
      expect(res.body).toMatchObject({ status: 'authenticated', expiresIn: 900 });
      const cookie = ([] as string[])
        .concat(res.headers['set-cookie'] ?? [])
        .find((c) => c.startsWith('orb_rt='));
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);

      const me = await request(server)
        .get(`${API}/auth/me`)
        .set(bearer(res.body.accessToken))
        .expect(200);
      expect(me.body.tenant.id).toBe(t.tenantId);
      expect(me.body.isPlatformAdmin).toBe(false);
      expect(me.body.branchScope).toBe('all');
      expect(me.body.permissions).toContain('payment.refund');
      expect(me.body.permissions).not.toContain('platform.tenants.manage');
    });

    it('answers unknown e-mails and wrong passwords identically', async () => {
      const wrong = await request(server)
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', freshIp())
        .send({ email: t.users.waiter!.email, password: 'not-the-password' })
        .expect(401);
      const unknown = await request(server)
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', freshIp())
        .send({ email: `nobody-${Date.now()}@test.cosmospos.local`, password: 'whatever-123' })
        .expect(401);
      expect(wrong.body.message).toBe(unknown.body.message);
    });

    it('locks the account after 5 failed attempts, even for the correct password', async () => {
      const ip = freshIp();
      for (let i = 0; i < 5; i++) {
        await request(server)
          .post(`${API}/auth/login`)
          .set('X-Forwarded-For', ip)
          .send({ email: t.users.locked!.email, password: `wrong-${i}` })
          .expect(401);
      }
      await request(server)
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', ip)
        .send({ email: t.users.locked!.email, password: PASSWORD })
        .expect(401);
      const user = await db.user.findUniqueOrThrow({ where: { id: t.users.locked!.id } });
      expect(user.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
      const audit = await db.auditLog.count({
        where: { entityId: user.id, action: 'auth.account_locked' },
      });
      expect(audit).toBe(1);
    });

    it('rate limits repeated attempts for one account from one IP (429)', async () => {
      const ip = freshIp();
      const statuses: number[] = [];
      for (let i = 0; i < 11; i++) {
        const res = await request(server)
          .post(`${API}/auth/login`)
          .set('X-Forwarded-For', ip)
          .send({ email: `ratelimit-${t.slug}@test.cosmospos.local`, password: 'x' });
        statuses.push(res.status);
      }
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(statuses[10]).toBe(429);
    });

    it('rejects malformed input with 400 and field details', async () => {
      const res = await request(server)
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', freshIp())
        .send({ login: '', password: '' })
        .expect(400);
      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ path: 'login' })]),
      );
    });

    it('requires a bearer token on protected routes', async () => {
      await request(server).get(`${API}/auth/me`).expect(401);
      await request(server).get(`${API}/auth/me`).set(bearer('garbage.token.value')).expect(401);
    });
  });

  describe('refresh tokens', () => {
    it('rotates on every refresh and revokes the whole family on reuse', async () => {
      const { refreshToken: first } = await login(app, t.users.waiter!.email);
      const r1 = await request(server)
        .post(`${API}/auth/refresh`)
        .set(cookieRequest(first))
        .expect(200);
      const second = refreshCookieFrom(r1)!;
      expect(second).toBeDefined();
      expect(second).not.toBe(first);
      expect(r1.body.status).toBe('authenticated');

      // Presenting the already-rotated token again = theft signal.
      await request(server).post(`${API}/auth/refresh`).set(cookieRequest(first)).expect(401);
      // The legitimate newest token is now revoked too.
      await request(server).post(`${API}/auth/refresh`).set(cookieRequest(second)).expect(401);
      // ...and so is the access token issued with it.
      await request(server).get(`${API}/auth/me`).set(bearer(r1.body.accessToken)).expect(401);
    });

    it('requires the CSRF header and an allowed Origin', async () => {
      const { refreshToken } = await login(app, t.users.waiter!.email);
      await request(server)
        .post(`${API}/auth/refresh`)
        .set('Cookie', `orb_rt=${refreshToken}`)
        .expect(403);
      await request(server)
        .post(`${API}/auth/refresh`)
        .set(cookieRequest(refreshToken))
        .set('Origin', 'https://evil.example')
        .expect(403);
      await request(server)
        .post(`${API}/auth/refresh`)
        .set(cookieRequest(refreshToken))
        .set('Origin', 'http://localhost:3000')
        .expect(200);
    });

    it('logout revokes the session and its access token', async () => {
      const { accessToken, refreshToken } = await login(app, t.users.waiter!.email);
      await request(server).get(`${API}/auth/me`).set(bearer(accessToken)).expect(200);
      await request(server).post(`${API}/auth/logout`).set(cookieRequest(refreshToken)).expect(204);
      await request(server).get(`${API}/auth/me`).set(bearer(accessToken)).expect(401);
      await request(server)
        .post(`${API}/auth/refresh`)
        .set(cookieRequest(refreshToken))
        .expect(401);
    });

    it('lists own sessions and revokes one; logout-all ends every session', async () => {
      const a = await login(app, t.users.limited!.email);
      const b = await login(app, t.users.limited!.email);
      const list = await request(server)
        .get(`${API}/auth/sessions`)
        .set(bearer(a.accessToken))
        .expect(200);
      const current = list.body.find((s: { current: boolean }) => s.current);
      const other = list.body.find((s: { current: boolean }) => !s.current);
      expect(current).toBeDefined();
      await request(server)
        .delete(`${API}/auth/sessions/${other.id}`)
        .set(bearer(a.accessToken))
        .expect(204);
      await request(server).get(`${API}/auth/me`).set(bearer(b.accessToken)).expect(401);
      await request(server).post(`${API}/auth/logout-all`).set(bearer(a.accessToken)).expect(204);
      await request(server).get(`${API}/auth/me`).set(bearer(a.accessToken)).expect(401);
    });
  });

  describe('password change', () => {
    it('requires the current password and revokes other sessions', async () => {
      const a = await login(app, t.users.changer!.email);
      const b = await login(app, t.users.changer!.email);
      await request(server)
        .post(`${API}/auth/password/change`)
        .set(bearer(a.accessToken))
        .send({ currentPassword: 'wrong-current', newPassword: 'Another-Password-2026' })
        .expect(400);
      await request(server)
        .post(`${API}/auth/password/change`)
        .set(bearer(a.accessToken))
        .send({ currentPassword: PASSWORD, newPassword: 'short' })
        .expect(400);
      await request(server)
        .post(`${API}/auth/password/change`)
        .set(bearer(a.accessToken))
        .send({ currentPassword: PASSWORD, newPassword: 'Another-Password-2026' })
        .expect(204);
      await request(server).get(`${API}/auth/me`).set(bearer(a.accessToken)).expect(200);
      await request(server).get(`${API}/auth/me`).set(bearer(b.accessToken)).expect(401);
      await login(app, t.users.changer!.email, 'Another-Password-2026');
    });
  });

  describe('invitations and password reset links', () => {
    it('invite → inspect → accept → login; the link works once', async () => {
      const { accessToken } = await login(app, t.users.owner!.email);
      const waiterRole = await db.role.findFirstOrThrow({
        where: { tenantId: null, key: 'waiter' },
      });
      const email = `invited-${t.slug}@test.cosmospos.local`;
      const invited = await request(server)
        .post(`${API}/users/invitations`)
        .set(bearer(accessToken))
        .send({
          email,
          fullName: 'Davetli Garson',
          assignments: [{ roleId: waiterRole.id, branchId: t.branches[0]!.id }],
        })
        .expect(201);
      expect(invited.body.user.status).toBe('invited');
      const url: string = invited.body.invitation.url;
      expect(url).toMatch(/^http:\/\/localhost:3000\/accept-invite#token=/);
      const token = url.split('#token=')[1]!;

      // Only the hash is stored.
      const stored = await db.authToken.findFirstOrThrow({
        where: { userId: invited.body.user.id },
      });
      expect(stored.tokenHash).not.toContain(token);

      // Invited users cannot log in yet.
      await request(server)
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', freshIp())
        .send({ email, password: PASSWORD })
        .expect(401);

      const info = await request(server)
        .post(`${API}/auth/invitations/inspect`)
        .send({ token })
        .expect(200);
      expect(info.body).toMatchObject({ email, tenantName: `Test ${t.slug.slice(5)}` });

      await request(server)
        .post(`${API}/auth/invitations/accept`)
        .send({ token, password: 'short' })
        .expect(400);
      await request(server)
        .post(`${API}/auth/invitations/accept`)
        .send({ token, password: PASSWORD })
        .expect(204);
      await request(server)
        .post(`${API}/auth/invitations/accept`)
        .send({ token, password: PASSWORD })
        .expect(400);
      await login(app, email);
    });

    it('reset link sets a new password and ends existing sessions', async () => {
      const owner = await login(app, t.users.owner!.email);
      const target = await login(app, t.users.waiter!.email);
      const link = await request(server)
        .post(`${API}/users/${t.users.waiter!.id}/password-reset-link`)
        .set(bearer(owner.accessToken))
        .expect(200);
      expect(link.body.url).toMatch(/\/reset-password#token=/);
      const token = link.body.url.split('#token=')[1];
      await request(server)
        .post(`${API}/auth/password/reset`)
        .send({ token, password: 'Reset-Password-2026' })
        .expect(204);
      await request(server).get(`${API}/auth/me`).set(bearer(target.accessToken)).expect(401);
      await login(app, t.users.waiter!.email, 'Reset-Password-2026');
      // Restore for other tests.
      const again = await request(server)
        .post(`${API}/users/${t.users.waiter!.id}/password-reset-link`)
        .set(bearer(owner.accessToken))
        .expect(200);
      await request(server)
        .post(`${API}/auth/password/reset`)
        .send({ token: again.body.url.split('#token=')[1], password: PASSWORD })
        .expect(204);
    });
  });

  describe('multi-factor authentication', () => {
    /** Turns two-step verification on from the account page. */
    async function optIn(accessToken: string) {
      const setup = await request(server)
        .post(`${API}/auth/mfa/setup`)
        .set(bearer(accessToken))
        .expect(200);
      const act = await request(server)
        .post(`${API}/auth/mfa/activate`)
        .set(bearer(accessToken))
        .send({ code: totpAt(setup.body.secret, currentStep()) })
        .expect(200);
      return { secret: setup.body.secret as string, recoveryCodes: act.body.recoveryCodes };
    }

    it('signs platform admins in with a password alone unless they opt in', async () => {
      const admin = await createPlatformAdmin(db);
      const first = await request(server)
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', freshIp())
        .send({ email: admin.email, password: PASSWORD })
        .expect(200);
      expect(first.body.status).toBe('authenticated');
      const me = await request(server)
        .get(`${API}/auth/me`)
        .set(bearer(first.body.accessToken))
        .expect(200);
      expect(me.body.isPlatformAdmin).toBe(true);
      expect(me.body.user.mfaEnabled).toBe(false);
      expect(me.body.permissions).toContain('platform.tenants.manage');
    });

    it('requires a code on every login once enabled; recovery codes work once', async () => {
      const admin = await createPlatformAdmin(db);
      const { accessToken } = await loginPlatformAdmin(app, admin.email);
      const enrolled = await optIn(accessToken);
      expect(enrolled.recoveryCodes).toHaveLength(10);

      // The secret is stored encrypted, never in plain text.
      const row = await db.user.findUniqueOrThrow({ where: { id: admin.id } });
      expect(Buffer.from(row.mfaSecretEncrypted!).toString('latin1')).not.toContain(
        enrolled.secret,
      );

      const next = await request(server)
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', freshIp())
        .send({ email: admin.email, password: PASSWORD })
        .expect(200);
      expect(next.body.status).toBe('mfa_required');
      expect(refreshCookieFrom(next)).toBeUndefined();
      const challengeToken = next.body.challengeToken;

      // Replaying the code used during activation is refused.
      await request(server)
        .post(`${API}/auth/mfa/verify`)
        .send({ challengeToken, code: totpAt(enrolled.secret, currentStep()) })
        .expect(401);
      await request(server)
        .post(`${API}/auth/mfa/verify`)
        .send({ challengeToken, code: totpAt(enrolled.secret, currentStep() + 1) })
        .expect(200);

      // Recovery codes work exactly once.
      const recovery = enrolled.recoveryCodes[0]!;
      for (const expected of [200, 401]) {
        const l = await request(server)
          .post(`${API}/auth/login`)
          .set('X-Forwarded-For', freshIp())
          .send({ email: admin.email, password: PASSWORD })
          .expect(200);
        await request(server)
          .post(`${API}/auth/mfa/verify`)
          .send({ challengeToken: l.body.challengeToken, recoveryCode: recovery })
          .expect(expected);
      }
    });

    it('burns the challenge after 5 wrong codes', async () => {
      const admin = await createPlatformAdmin(db);
      const enrolled = await optIn((await loginPlatformAdmin(app, admin.email)).accessToken);
      const l = await request(server)
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', freshIp())
        .send({ email: admin.email, password: PASSWORD })
        .expect(200);
      for (let i = 0; i < 5; i++) {
        await request(server)
          .post(`${API}/auth/mfa/verify`)
          .send({ challengeToken: l.body.challengeToken, code: '000000' })
          .expect(401);
      }
      await request(server)
        .post(`${API}/auth/mfa/verify`)
        .send({
          challengeToken: l.body.challengeToken,
          code: totpAt(enrolled.secret, currentStep() + 1),
        })
        .expect(401);
    });

    it('lets restaurant users opt in from their account', async () => {
      const { accessToken } = await login(app, t.users.limited!.email);
      const setup = await request(server)
        .post(`${API}/auth/mfa/setup`)
        .set(bearer(accessToken))
        .expect(200);
      expect(setup.body.otpauthUri).toMatch(/^otpauth:\/\/totp\/CosmosPos/);
      await request(server)
        .post(`${API}/auth/mfa/activate`)
        .set(bearer(accessToken))
        .send({ code: '123456' === totpAt(setup.body.secret, currentStep()) ? '654321' : '123456' })
        .expect(400);
      const act = await request(server)
        .post(`${API}/auth/mfa/activate`)
        .set(bearer(accessToken))
        .send({ code: totpAt(setup.body.secret, currentStep()) })
        .expect(200);
      expect(act.body.recoveryCodes).toHaveLength(10);
      const next = await request(server)
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', freshIp())
        .send({ email: t.users.limited!.email, password: PASSWORD })
        .expect(200);
      expect(next.body.status).toBe('mfa_required');
    });
  });
});
