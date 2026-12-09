/**
 * Creates a throw-away platform administrator for the acceptance tests and prints its
 * e-mail. Refuses to run on anything but a *_test database.
 *   E2E_PASSWORD=… tsx scripts/e2e-platform-admin.ts
 */
import { randomBytes } from 'node:crypto';
import { createPrismaClient } from '../src/prisma/create-prisma-client.js';
import { hashSecret } from '../src/security/password.js';

async function main(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL ?? '';
  const password = process.env.E2E_PASSWORD;
  if (!/_test(\?|$)/.test(url)) throw new Error('TEST_DATABASE_URL must be a *_test database');
  if (!password) throw new Error('E2E_PASSWORD is required');
  const db = createPrismaClient({ connectionString: url });
  try {
    const role = await db.role.findFirstOrThrow({
      where: { tenantId: null, key: 'platform_admin' },
    });
    const user = await db.user.create({
      data: {
        email: `e2e-${randomBytes(6).toString('hex')}@test.cosmospos.local`,
        fullName: 'E2E Platform',
        status: 'active',
        passwordHash: await hashSecret(password),
      },
    });
    await db.userRole.create({ data: { userId: user.id, roleId: role.id } });
    console.log(user.email);
  } finally {
    await db.$disconnect();
  }
}
void main();
