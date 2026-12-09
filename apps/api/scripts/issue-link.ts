/**
 * Issues a one-time invitation or password-reset link for an existing user.
 *
 *   npm run auth:link -w @cosmospos/api -- <email> [invitation|password_reset]
 *
 * CosmosPos has no e-mail provider configured yet (docs/product/OPEN_ISSUES.md),
 * so seeded users (platform admin, demo staff) get their first password
 * through a link printed here. Runs as the migration/owner role, is audited,
 * and invalidates earlier unused links of the same type.
 */
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import type { ApiEnv } from '../src/config/env.js';
import { TokenLinkService } from '../src/auth/token-link.service.js';
import { createPrismaClient } from '../src/prisma/create-prisma-client.js';

loadEnv({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

async function main(): Promise<void> {
  const [emailArg, typeArg = 'invitation'] = process.argv.slice(2);
  if (!emailArg || (typeArg !== 'invitation' && typeArg !== 'password_reset')) {
    console.error(
      'Usage: npm run auth:link -w @cosmospos/api -- <email> [invitation|password_reset]',
    );
    process.exit(2);
  }
  const connectionString = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_MIGRATION_URL is required');
  const links = new TokenLinkService({
    APP_PUBLIC_URL: process.env.APP_PUBLIC_URL ?? 'http://localhost:3000',
  } as ApiEnv);
  const prisma = createPrismaClient({ connectionString });
  try {
    const email = emailArg.trim().toLowerCase();
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { email } });
      if (!user || user.deletedAt) throw new Error(`No user with e-mail ${email}`);
      if (typeArg === 'invitation' && user.status !== 'invited') {
        throw new Error(
          'User already accepted the invitation; issue a password_reset link instead.',
        );
      }
      if (typeArg === 'password_reset' && user.status !== 'active') {
        throw new Error('Password reset links are only for active users.');
      }
      const link = await links.issueLink(tx, { userId: user.id, type: typeArg });
      await tx.auditLog.create({
        data: {
          tenantId: user.tenantId,
          actorType: 'system',
          action: typeArg === 'invitation' ? 'cli.invitation_issued' : 'cli.password_reset_issued',
          entityType: 'user',
          entityId: user.id,
        },
      });
      return link;
    });
    console.log(
      `\n${typeArg} link for ${email} (valid until ${result.expiresAt}):\n\n  ${result.url}\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(`[auth:link] ${(err as Error).message}`);
  process.exit(1);
});
