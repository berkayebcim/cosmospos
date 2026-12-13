import { randomBytes, randomInt } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { hashSecret } from '../src/security/password.js';
import { currentStep, totpAt } from '../src/security/totp.js';
import type { createTestPrisma } from './helpers.js';

type Db = ReturnType<typeof createTestPrisma>;

export const PASSWORD = 'mor-kapi-ince-cay-2026!';
export const API = '/api/v1';

/** Unique per run so suites can be re-run against the same test database. */
export const runId = () => randomBytes(4).toString('hex');

/** A distinct client IP per scenario (TRUST_PROXY is on in tests). */
export const freshIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;

let passwordHash: Promise<string> | undefined;
const sharedHash = () => (passwordHash ??= hashSecret(PASSWORD));

export interface TenantFixture {
  tenantId: string;
  slug: string;
  branches: { id: string; slug: string }[];
  users: Record<string, { id: string; email: string }>;
}

/**
 * Creates a tenant with active users (password = PASSWORD) through the owner
 * connection. `users` maps a label to a system role key and optional branch index.
 */
export async function createTenant(
  db: Db,
  options: {
    plan: 'starter' | 'pro' | 'enterprise';
    branches: number;
    users: Record<string, { role: string; branch?: number }>;
  },
): Promise<TenantFixture> {
  const id = runId();
  const plan = await db.plan.findUniqueOrThrow({ where: { code: options.plan } });
  const tenant = await db.tenant.create({
    data: { name: `Test ${id}`, slug: `test-${id}`, status: 'active' },
  });
  const now = new Date();
  await db.subscription.create({
    data: {
      tenantId: tenant.id,
      planId: plan.id,
      status: 'active',
      currentPeriodStart: now,
      currentPeriodEnd: new Date(now.getTime() + 30 * 86_400_000),
    },
  });
  const branches = [];
  for (let i = 0; i < options.branches; i++) {
    branches.push(
      await db.branch.create({
        data: { tenantId: tenant.id, name: `Şube ${i + 1}`, slug: `sube-${i + 1}` },
        select: { id: true, slug: true },
      }),
    );
  }
  const roles = new Map(
    (await db.role.findMany({ where: { tenantId: null } })).map((r) => [r.key, r.id]),
  );
  const users: TenantFixture['users'] = {};
  for (const [label, spec] of Object.entries(options.users)) {
    const user = await db.user.create({
      data: {
        tenantId: tenant.id,
        email: `${label}-${id}@test.cosmospos.local`,
        fullName: `${label} ${id}`,
        status: 'active',
        passwordHash: await sharedHash(),
      },
    });
    await db.userRole.create({
      data: {
        userId: user.id,
        roleId: roles.get(spec.role)!,
        branchId: spec.branch === undefined ? null : branches[spec.branch]!.id,
      },
    });
    users[label] = { id: user.id, email: user.email };
  }
  return { tenantId: tenant.id, slug: tenant.slug, branches, users };
}

export async function createPlatformAdmin(db: Db): Promise<{ id: string; email: string }> {
  const id = runId();
  const role = await db.role.findFirstOrThrow({ where: { tenantId: null, key: 'platform_admin' } });
  const user = await db.user.create({
    data: {
      email: `platform-${id}@test.cosmospos.local`,
      fullName: `Platform ${id}`,
      status: 'active',
      passwordHash: await sharedHash(),
    },
  });
  await db.userRole.create({ data: { userId: user.id, roleId: role.id } });
  return { id: user.id, email: user.email };
}

export function refreshCookieFrom(res: request.Response): string | undefined {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const match = cookies.find((c) => c.startsWith('orb_rt='));
  const value = match?.split(';')[0]?.slice('orb_rt='.length);
  return value ? value : undefined;
}

/**
 * Signs a test user in. Staff-only accounts (waiter, kitchen) cannot open the
 * management panel, so without an explicit portal the helper uses the login a
 * real person in that role would use: management first, then waiter, kitchen.
 */
export async function login(
  app: INestApplication,
  email: string,
  password = PASSWORD,
  portal?: 'management' | 'waiter' | 'kitchen',
): Promise<{ accessToken: string; refreshToken: string }> {
  const tries = portal ? [portal] : (['management', 'waiter', 'kitchen'] as const);
  for (const p of tries) {
    const res = await request(app.getHttpServer())
      .post(`${API}/auth/login`)
      .set('X-Forwarded-For', freshIp())
      .send({ email, password, portal: p });
    if (res.status === 403 && !portal) continue;
    if (res.status !== 200) throw new Error(`Login failed (${res.status}): ${res.text}`);
    if (res.body.status !== 'authenticated') {
      throw new Error(`Expected direct login, got ${res.body.status}`);
    }
    return { accessToken: res.body.accessToken, refreshToken: refreshCookieFrom(res)! };
  }
  throw new Error(`No login accepts ${email}`);
}

/** Completes the mandatory MFA enrollment for a fresh platform admin. */
export async function loginPlatformAdmin(
  app: INestApplication,
  email: string,
): Promise<{ accessToken: string; secret: string; recoveryCodes: string[] }> {
  const server = app.getHttpServer();
  const first = await request(server)
    .post(`${API}/auth/login`)
    .set('X-Forwarded-For', freshIp())
    .send({ email, password: PASSWORD })
    .expect(200);
  if (first.body.status !== 'mfa_enrollment_required') {
    throw new Error(`Expected enrollment, got ${first.body.status}`);
  }
  const start = await request(server)
    .post(`${API}/auth/mfa/enroll/start`)
    .send({ challengeToken: first.body.challengeToken })
    .expect(200);
  const confirm = await request(server)
    .post(`${API}/auth/mfa/enroll/confirm`)
    .send({
      challengeToken: first.body.challengeToken,
      code: totpAt(start.body.secret, currentStep()),
    })
    .expect(200);
  return {
    accessToken: confirm.body.accessToken,
    secret: start.body.secret,
    recoveryCodes: confirm.body.recoveryCodes,
  };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
export const cookieRequest = (refreshToken: string) => ({
  Cookie: `orb_rt=${refreshToken}`,
  'X-Requested-With': 'cosmospos',
});
