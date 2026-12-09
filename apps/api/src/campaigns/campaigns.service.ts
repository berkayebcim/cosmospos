import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { CampaignView } from '@cosmospos/types';
import type { campaignSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertBranchAccess, assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { isRunning, localClock, type CampaignRule } from './campaign-pricing.js';

type Input = z.infer<typeof campaignSchema>;

const toMinute = (hhmm: string | null) => {
  if (hhmm === null) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
};
const toHhmm = (min: number | null) =>
  min === null
    ? null
    : `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const date = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);

function fail(path: string, message: string): never {
  throw new BadRequestException({ message, details: [{ path, message }] });
}

/** Time-limited price rules; list prices are never edited. */
@Injectable()
export class CampaignsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(auth: AuthContext): Promise<CampaignView[]> {
    assertCan(auth, 'menu.view');
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const [rows, branches] = await Promise.all([
        tx.campaign.findMany({
          where: { tenantId },
          orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
        }),
        tx.branch.findMany({
          where: { tenantId, deletedAt: null },
          select: { id: true, name: true, timezone: true },
        }),
      ]);
      const now = new Date();
      return rows.map((r) => {
        const rule: CampaignRule = {
          id: r.id,
          name: r.name,
          kind: r.kind,
          percentBps: r.percentBps,
          priceMinor: r.priceMinor,
          productIds: r.productIds,
          categoryIds: r.categoryIds,
          daysOfWeek: r.daysOfWeek,
          startMinute: r.startMinute,
          endMinute: r.endMinute,
          startsOn: day(r.startsOn),
          endsOn: day(r.endsOn),
        };
        const covered = branches.filter((b) => !r.branchId || b.id === r.branchId);
        const branch = r.branchId ? branches.find((b) => b.id === r.branchId) : null;
        return {
          id: r.id,
          name: r.name,
          branch: branch ? { id: branch.id, name: branch.name } : null,
          kind: r.kind,
          percent: r.percentBps === null ? null : r.percentBps / 100,
          priceMinor: r.priceMinor,
          productIds: r.productIds,
          categoryIds: r.categoryIds,
          daysOfWeek: r.daysOfWeek,
          startTime: toHhmm(r.startMinute),
          endTime: toHhmm(r.endMinute),
          startsOn: rule.startsOn,
          endsOn: rule.endsOn,
          isActive: r.isActive,
          activeNow:
            r.isActive && covered.some((b) => isRunning(rule, localClock(b.timezone, now))),
          createdAt: r.createdAt.toISOString(),
        };
      });
    });
  }

  private async validate(tx: Tx, tenantId: string, input: Input) {
    if (input.branchId) {
      const b = await tx.branch.count({ where: { id: input.branchId, tenantId, deletedAt: null } });
      if (!b) fail('branchId', 'Şube bulunamadı.');
    }
    const productIds = [...new Set(input.productIds)];
    if (productIds.length) {
      const products = await tx.product.findMany({
        where: { tenantId, id: { in: productIds }, deletedAt: null },
        select: { id: true, name: true, _count: { select: { variants: true } } },
      });
      if (products.length !== productIds.length) fail('productIds', 'Ürün bulunamadı.');
      const withVariants = products.find((p) => p._count.variants > 0);
      if (input.kind === 'fixed_price' && withVariants) {
        fail(
          'productIds',
          `${withVariants.name} seçenekli bir ürün; sabit fiyat yerine yüzde indirim kullanın.`,
        );
      }
    }
    const categoryIds = [...new Set(input.categoryIds)];
    if (categoryIds.length) {
      const n = await tx.category.count({
        where: { tenantId, id: { in: categoryIds }, deletedAt: null },
      });
      if (n !== categoryIds.length) fail('categoryIds', 'Kategori bulunamadı.');
    }
    return {
      name: input.name,
      branchId: input.branchId,
      kind: input.kind,
      percentBps: input.kind === 'percent' ? Math.round(input.percent! * 100) : null,
      priceMinor: input.kind === 'fixed_price' ? input.priceMinor! : null,
      productIds,
      categoryIds,
      daysOfWeek: [...new Set(input.daysOfWeek)].sort(),
      startMinute: toMinute(input.startTime),
      endMinute: toMinute(input.endTime),
      startsOn: date(input.startsOn),
      endsOn: date(input.endsOn),
      isActive: input.isActive,
    };
  }

  async save(
    auth: AuthContext,
    id: string | null,
    input: Input,
    meta: RequestMeta,
  ): Promise<CampaignView> {
    assertCan(auth, 'product.edit', null);
    if (input.branchId) assertBranchAccess(auth, input.branchId);
    const tenantId = tenantOf(auth);
    const savedId = await this.prisma.withTenant(tenantId, async (tx) => {
      const data = await this.validate(tx, tenantId, input);
      const before = id ? await tx.campaign.findFirst({ where: { id, tenantId } }) : null;
      if (id && !before) throw new NotFoundException('Kampanya bulunamadı.');
      const row = id
        ? await tx.campaign.update({ where: { id }, data })
        : await tx.campaign.create({ data: { ...data, tenantId, createdById: auth.userId } });
      await this.audit.record(tx, {
        tenantId,
        branchId: row.branchId,
        actorUserId: auth.userId,
        action: id ? 'campaign.updated' : 'campaign.created',
        entityType: 'campaign',
        entityId: row.id,
        before: before
          ? {
              name: before.name,
              percentBps: before.percentBps,
              priceMinor: before.priceMinor,
              isActive: before.isActive,
            }
          : undefined,
        after: {
          name: row.name,
          percentBps: row.percentBps,
          priceMinor: row.priceMinor,
          isActive: row.isActive,
        },
        meta,
      });
      return row.id;
    });
    return (await this.list(auth)).find((c) => c.id === savedId)!;
  }
}
