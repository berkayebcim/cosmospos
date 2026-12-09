import { randomBytes } from 'node:crypto';
import { PERMISSIONS, SYSTEM_ROLES } from '@cosmospos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPrisma } from './helpers.js';

type Db = ReturnType<typeof createTestPrisma>;

/** Unique suffix per test run so suites are re-runnable on the same database. */
const RUN = randomBytes(6).toString('hex');
const token = () => randomBytes(24).toString('base64url');

/** Runs `fn`, expecting PostgreSQL to reject it with a message matching `pattern`. */
async function expectDbError(fn: () => Promise<unknown>, pattern: RegExp) {
  await expect(fn()).rejects.toThrow(pattern);
}

describe('Database schema, seed and integrity rules (real PostgreSQL)', () => {
  let db: Db;
  let tenantId: string;
  let branchId: string;

  beforeAll(async () => {
    db = createTestPrisma();
    const tenant = await db.tenant.findUniqueOrThrow({ where: { slug: 'cosmospos-demo' } });
    tenantId = tenant.id;
    branchId = (await db.branch.findFirstOrThrow({ where: { tenantId, slug: 'merkez' } })).id;
  });

  afterAll(async () => {
    await db?.$disconnect();
  });

  it('stores instants unshifted whatever time zone the server is set to', async () => {
    const at = new Date('2026-12-09T21:01:00.000Z');
    const [row] = await db.$queryRaw<{ epoch: number }[]>`
      SELECT EXTRACT(EPOCH FROM ${at}::timestamptz)::float8 AS epoch`;
    expect(row!.epoch * 1000).toBe(at.getTime());
  });

  describe('reference data', () => {
    it('seeds the 14 major allergens', async () => {
      expect(await db.allergen.count()).toBe(14);
    });

    it('seeds the permission catalog and system roles', async () => {
      expect(await db.permission.count()).toBe(PERMISSIONS.length);
      const roles = await db.role.findMany({
        where: { tenantId: null },
        include: { permissions: true },
      });
      expect(roles).toHaveLength(SYSTEM_ROLES.length);
      const waiter = roles.find((r) => r.key === 'waiter');
      expect(waiter?.permissions.length).toBe(
        SYSTEM_ROLES.find((r) => r.key === 'waiter')?.permissions.length,
      );
    });

    it('stores plan limits as editable data, not code', async () => {
      const plans = await db.plan.findMany({
        include: { features: true },
        orderBy: { sortOrder: 'asc' },
      });
      expect(plans.map((p) => p.code)).toEqual(['starter', 'pro', 'enterprise']);
      const starterBranches = plans[0]?.features.find((f) => f.key === 'limit.branches');
      expect(starterBranches?.limitValue).toBe(1);
      const enterpriseBranches = plans[2]?.features.find((f) => f.key === 'limit.branches');
      expect(enterpriseBranches?.limitValue).toBeNull(); // unlimited
    });
  });

  describe('demo tenant', () => {
    it('is explicitly marked as demo', async () => {
      const tenant = await db.tenant.findUniqueOrThrow({ where: { id: tenantId } });
      expect(tenant.isDemo).toBe(true);
      expect(tenant.name).toBe('CosmosPos Demo Restaurant');
    });

    it('has two branches with tables, and exactly one active unguessable QR per table', async () => {
      const branches = await db.branch.findMany({ where: { tenantId }, orderBy: { slug: 'asc' } });
      expect(branches.map((b) => b.name)).toEqual(['Merkez Şube', 'Sahil Şube']);

      const tables = await db.diningTable.findMany({
        where: { tenantId },
        include: { qrCodes: { where: { status: 'active' } } },
      });
      expect(tables).toHaveLength(14);
      const tokens = tables.map((t) => {
        expect(t.qrCodes).toHaveLength(1);
        return t.qrCodes[0]!.token;
      });
      expect(new Set(tokens).size).toBe(tokens.length);
      for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{32,}$/);
    });

    it('keeps unknown nutrition values NULL instead of 0', async () => {
      const chicken = await db.product.findFirstOrThrow({
        where: { tenantId, slug: 'izgara-tavuk' },
        include: { nutrition: true },
      });
      expect(chicken.nutrition).toBeNull();

      const lemonade = await db.product.findFirstOrThrow({
        where: { tenantId, slug: 'limonata' },
        include: { nutrition: true },
      });
      expect(lemonade.nutrition?.fiberG).toBeNull();
      expect(lemonade.nutrition?.energyKcal?.toString()).toBe('120');
    });

    it('declares allergens for the cheeseburger, including "may contain"', async () => {
      const burger = await db.product.findFirstOrThrow({
        where: { tenantId, slug: 'cheeseburger' },
        include: { allergens: { include: { allergen: true } } },
      });
      const byCode = Object.fromEntries(burger.allergens.map((a) => [a.allergen.code, a.presence]));
      expect(byCode).toMatchObject({ gluten: 'contains', milk: 'contains', sesame: 'may_contain' });
    });

    it('stores the hamburger recipe from the product brief', async () => {
      const recipe = await db.recipe.findFirstOrThrow({
        where: { tenantId, product: { slug: 'cheeseburger' }, variantId: null },
        include: { items: { include: { inventoryItem: true } } },
      });
      const items = Object.fromEntries(
        recipe.items.map((i) => [i.inventoryItem.name, i.quantity.toString()]),
      );
      expect(items).toEqual({
        'Dana kıyma': '0.15',
        'Brioche ekmek': '1',
        'Burger sosu': '0.02',
        'Cheddar peyniri': '0.03',
      });
    });

    it('creates staff users without default passwords', async () => {
      const users = await db.user.findMany({ where: { tenantId } });
      expect(users).toHaveLength(5);
      for (const u of users) {
        expect(u.passwordHash).toBeNull();
        expect(u.status).toBe('invited');
      }
    });
  });

  describe('integrity rules enforced by PostgreSQL', () => {
    it('allows at most one active QR code per table', async () => {
      const table = await db.diningTable.findFirstOrThrow({
        where: { tenantId, branchId, number: 1 },
      });
      await expectDbError(
        () => db.qrCode.create({ data: { tenantId, branchId, tableId: table.id, token: token() } }),
        /Unique constraint|qr_codes_one_active_per_table/,
      );

      // Rotation: revoke old, then a new active code is accepted.
      await db.$transaction(async (tx) => {
        await tx.qrCode.updateMany({
          where: { tableId: table.id, status: 'active' },
          data: { status: 'revoked', revokedAt: new Date() },
        });
        await tx.qrCode.create({
          data: { tenantId, branchId, tableId: table.id, token: token() },
        });
      });
      expect(await db.qrCode.count({ where: { tableId: table.id, status: 'active' } })).toBe(1);
    });

    it('allows at most one open session per table', async () => {
      const table = await db.diningTable.findFirstOrThrow({
        where: { tenantId, branchId, number: 2 },
      });
      // Close a session left open by a previous run (sessions are closed, never deleted).
      await db.tableSession.updateMany({
        where: { tableId: table.id, status: 'open' },
        data: { status: 'closed', closedAt: new Date() },
      });
      await db.tableSession.create({ data: { tenantId, branchId, tableId: table.id } });
      await expectDbError(
        () => db.tableSession.create({ data: { tenantId, branchId, tableId: table.id } }),
        /Unique constraint|table_sessions_one_open_per_table/,
      );
    });

    it('rejects non-lowercase emails', async () => {
      await expectDbError(
        () => db.user.create({ data: { email: 'Upper@Example.com', fullName: 'X' } }),
        /users_email_lowercase/,
      );
    });

    it('rejects negative prices and out-of-range tax rates', async () => {
      const category = await db.category.findFirstOrThrow({ where: { tenantId } });
      await expectDbError(
        () =>
          db.product.create({
            data: {
              tenantId,
              categoryId: category.id,
              name: 'Bad',
              slug: `bad-price-${RUN}`,
              basePriceMinor: -1,
            },
          }),
        /products_price_non_negative/,
      );
      await expectDbError(
        () =>
          db.product.create({
            data: {
              tenantId,
              categoryId: category.id,
              name: 'Bad',
              slug: `bad-tax-${RUN}`,
              basePriceMinor: 100,
              taxRateBps: 12000,
            },
          }),
        /products_tax_rate_range/,
      );
    });

    describe('financial records', () => {
      let paymentId: string;
      let checkId: string;
      const checkNumber = 900_000 + Math.floor(Math.random() * 99_999);

      beforeAll(async () => {
        // 1.000 TL check paid with 300 cash + 400 card + 300 online => 3 payment rows.
        const check = await db.check.create({
          data: { tenantId, branchId, checkNumber, subtotalMinor: 100000, totalMinor: 100000 },
        });
        checkId = check.id;
        const tenders = [
          { method: 'cash' as const, amountMinor: 30000 },
          { method: 'card_manual' as const, amountMinor: 40000 },
          {
            method: 'online' as const,
            amountMinor: 30000,
            isSandbox: true,
            provider: 'sandbox',
            providerPaymentId: `sbx_${RUN}`,
          },
        ];
        for (const [i, t] of tenders.entries()) {
          const payment = await db.payment.create({
            data: {
              tenantId,
              branchId,
              checkId: check.id,
              status: 'succeeded',
              idempotencyKey: `int-${RUN}-${i}`,
              ...t,
            },
          });
          await db.paymentTransaction.create({
            data: {
              tenantId,
              paymentId: payment.id,
              type: 'record',
              status: 'succeeded',
              amountMinor: t.amountMinor,
            },
          });
          paymentId ??= payment.id;
        }
        const sum = await db.payment.aggregate({
          where: { checkId: check.id },
          _sum: { amountMinor: true },
          _count: true,
        });
        expect(sum._count).toBe(3);
        expect(sum._sum.amountMinor).toBe(100000);
      });

      it('payments can never be deleted', async () => {
        await expectDbError(
          () => db.payment.delete({ where: { id: paymentId } }),
          /permanent financial\/audit records/,
        );
      });

      it('payment transactions are immutable ledger entries', async () => {
        const tx = await db.paymentTransaction.findFirstOrThrow({ where: { paymentId } });
        await expectDbError(
          () => db.paymentTransaction.update({ where: { id: tx.id }, data: { amountMinor: 1 } }),
          /immutable ledger entries/,
        );
        await expectDbError(
          () => db.paymentTransaction.delete({ where: { id: tx.id } }),
          /permanent/,
        );
      });

      it('rejects zero/negative payments and over-refunds', async () => {
        const check = { id: checkId };
        await expectDbError(
          () =>
            db.payment.create({
              data: {
                tenantId,
                branchId,
                checkId: check.id,
                method: 'cash',
                amountMinor: 0,
                idempotencyKey: `zero-${RUN}`,
              },
            }),
          /payments_amounts/,
        );
        await expectDbError(
          () => db.payment.update({ where: { id: paymentId }, data: { refundedMinor: 999999 } }),
          /payments_amounts/,
        );
      });

      it('enforces payment idempotency keys per tenant', async () => {
        const check = { id: checkId };
        await expectDbError(
          () =>
            db.payment.create({
              data: {
                tenantId,
                branchId,
                checkId: check.id,
                method: 'cash',
                amountMinor: 100,
                idempotencyKey: `int-${RUN}-0`,
              },
            }),
          /Unique constraint/,
        );
      });

      it('audit logs and stock movements are append-only', async () => {
        const log = await db.auditLog.findFirstOrThrow({
          where: { tenantId, action: 'seed.demo_tenant.created' },
        });
        await expectDbError(
          () => db.auditLog.update({ where: { id: log.id }, data: { action: 'x' } }),
          /immutable/,
        );
        await expectDbError(() => db.auditLog.delete({ where: { id: log.id } }), /permanent/);

        const item = await db.inventoryItem.findFirstOrThrow({ where: { tenantId } });
        const movement = await db.stockMovement.create({
          data: {
            tenantId,
            branchId,
            inventoryItemId: item.id,
            type: 'purchase_in',
            quantity: '5.000',
          },
        });
        await expectDbError(
          () => db.stockMovement.update({ where: { id: movement.id }, data: { quantity: '1' } }),
          /immutable/,
        );
      });

      it('deduplicates webhook events per provider', async () => {
        const data = {
          provider: 'sandbox',
          eventId: `evt_dup_${RUN}`,
          signatureValid: true,
          payload: {},
        };
        await db.webhookEvent.create({ data });
        await expectDbError(() => db.webhookEvent.create({ data }), /Unique constraint/);
      });
    });
  });
});
