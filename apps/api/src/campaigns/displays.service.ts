import { randomBytes } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { DisplayScreenView, PublicDisplay, PublicDisplayOrder } from '@cosmospos/types';
import type { displayScreenSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertBranchAccess, assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { PublicMenuService } from '../tables/public-menu.service.js';

type Input = z.infer<typeof displayScreenSchema>;
type Row = {
  id: string;
  branchId: string;
  name: string;
  mode: 'order_status' | 'menu_board';
  token: string;
  isActive: boolean;
  message: string | null;
  slideSeconds: number;
  categoryIds: string[];
  lastSeenAt: Date | null;
  createdAt: Date;
};

const PLATFORM_SOURCES = new Set(['yemeksepeti', 'getir', 'trendyol', 'migros']);
const READY_WINDOW_MS = 30 * 60_000;
const PREPARING_WINDOW_MS = 6 * 3600_000;
const newToken = () => randomBytes(18).toString('base64url');

const view = (r: Row): DisplayScreenView => ({
  id: r.id,
  branchId: r.branchId,
  name: r.name,
  mode: r.mode,
  token: r.token,
  path: `/ekran/${r.token}`,
  isActive: r.isActive,
  message: r.message,
  slideSeconds: r.slideSeconds,
  categoryIds: r.categoryIds,
  lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
});

/**
 * Salon screens opened by a secret link (TV, tablet): a live "preparing / ready" board
 * for counter and package orders, or a rotating menu board. The link shows order
 * numbers only; rotating the link revokes the old one.
 */
@Injectable()
export class DisplaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly menus: PublicMenuService,
  ) {}

  private guard(auth: AuthContext, branchId: string) {
    assertBranchAccess(auth, branchId);
    assertCan(auth, 'qr.manage', branchId);
    return tenantOf(auth);
  }

  private async branch(tx: Tx, tenantId: string, branchId: string) {
    const b = await tx.branch.findFirst({ where: { id: branchId, tenantId, deletedAt: null } });
    if (!b) throw new NotFoundException('Şube bulunamadı.');
  }

  private async checkCategories(tx: Tx, tenantId: string, ids: string[]) {
    if (!ids.length) return;
    const n = await tx.category.count({ where: { tenantId, id: { in: ids }, deletedAt: null } });
    if (n !== new Set(ids).size) {
      const message = 'Kategori bulunamadı.';
      throw new BadRequestException({ message, details: [{ path: 'categoryIds', message }] });
    }
  }

  async list(auth: AuthContext, branchId: string): Promise<DisplayScreenView[]> {
    const tenantId = this.guard(auth, branchId);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await this.branch(tx, tenantId, branchId);
      const rows = await tx.displayScreen.findMany({
        where: { branchId },
        orderBy: { createdAt: 'asc' },
      });
      return rows.map(view);
    });
  }

  async save(
    auth: AuthContext,
    branchId: string,
    id: string | null,
    input: Input,
    meta: RequestMeta,
  ): Promise<DisplayScreenView> {
    const tenantId = this.guard(auth, branchId);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await this.branch(tx, tenantId, branchId);
      await this.checkCategories(tx, tenantId, input.categoryIds);
      const data = { ...input, categoryIds: [...new Set(input.categoryIds)] };
      let row: Row;
      if (id) {
        const before = await tx.displayScreen.findFirst({ where: { id, branchId } });
        if (!before) throw new NotFoundException('Ekran bulunamadı.');
        row = await tx.displayScreen.update({ where: { id }, data });
      } else {
        row = await tx.displayScreen.create({
          data: { ...data, tenantId, branchId, token: newToken() },
        });
      }
      await this.audit.record(tx, {
        tenantId,
        branchId,
        actorUserId: auth.userId,
        action: id ? 'display.updated' : 'display.created',
        entityType: 'display_screen',
        entityId: row.id,
        after: { name: row.name, mode: row.mode, isActive: row.isActive },
        meta,
      });
      return view(row);
    });
  }

  async rotate(
    auth: AuthContext,
    branchId: string,
    id: string,
    meta: RequestMeta,
  ): Promise<DisplayScreenView> {
    const tenantId = this.guard(auth, branchId);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const before = await tx.displayScreen.findFirst({ where: { id, branchId } });
      if (!before) throw new NotFoundException('Ekran bulunamadı.');
      const row = await tx.displayScreen.update({ where: { id }, data: { token: newToken() } });
      await this.audit.record(tx, {
        tenantId,
        branchId,
        actorUserId: auth.userId,
        action: 'display.link_rotated',
        entityType: 'display_screen',
        entityId: id,
        meta,
      });
      return view(row);
    });
  }

  /** Public: same 404 for unknown, inactive and revoked links. */
  async publicView(token: string): Promise<PublicDisplay> {
    const screen = await this.prisma.withSystem((tx) =>
      tx.displayScreen.findFirst({
        where: {
          token,
          isActive: true,
          branch: {
            isActive: true,
            deletedAt: null,
            tenant: { status: { in: ['active', 'trial'] } },
          },
        },
        include: {
          branch: { select: { name: true, currency: true, tenant: { select: { name: true } } } },
        },
      }),
    );
    if (!screen) throw new NotFoundException('Ekran bağlantısı geçerli değil.');
    const now = new Date();
    const base: PublicDisplay = {
      mode: screen.mode,
      business: screen.branch.tenant.name,
      branch: screen.branch.name,
      currency: screen.branch.currency,
      message: screen.message,
      slideSeconds: screen.slideSeconds,
      serverTime: now.toISOString(),
      preparing: [],
      ready: [],
      categories: [],
    };

    await this.prisma.withTenant(screen.tenantId, async (tx) => {
      // Heartbeat at most once a minute, so the panel can show "last seen".
      if (!screen.lastSeenAt || now.getTime() - screen.lastSeenAt.getTime() > 60_000) {
        await tx.displayScreen.update({ where: { id: screen.id }, data: { lastSeenAt: now } });
      }
      if (screen.mode !== 'order_status') return;
      const rows = await tx.order.findMany({
        where: {
          branchId: screen.branchId,
          tableId: null,
          OR: [
            {
              status: { in: ['accepted', 'preparing', 'partially_ready'] },
              placedAt: { gte: new Date(now.getTime() - PREPARING_WINDOW_MS) },
            },
            { status: 'ready', readyAt: { gte: new Date(now.getTime() - READY_WINDOW_MS) } },
          ],
        },
        orderBy: [{ readyAt: 'desc' }, { orderNumber: 'asc' }],
        select: { orderNumber: true, status: true, source: true },
        take: 80,
      });
      const item = (o: (typeof rows)[number]): PublicDisplayOrder => ({
        number: o.orderNumber,
        channel: PLATFORM_SOURCES.has(o.source) ? 'online' : 'counter',
      });
      base.ready = rows.filter((o) => o.status === 'ready').map(item);
      base.preparing = rows
        .filter((o) => o.status !== 'ready')
        .map(item)
        .sort((a, b) => a.number - b.number);
    });

    if (screen.mode === 'menu_board') {
      const menu = await this.menus.staffMenu(screen.tenantId, screen.branchId);
      const wanted = new Set(screen.categoryIds);
      base.categories = menu.categories
        .filter((c) => wanted.size === 0 || wanted.has(c.id))
        .map((c) => ({
          id: c.id,
          name: c.name,
          items: menu.products
            .filter((p) => p.categoryId === c.id)
            .map((p) => {
              const variant = p.variants.find((v) => v.isDefault) ?? p.variants[0];
              const price = variant?.priceMinor ?? p.priceMinor;
              const list = variant ? variant.listPriceMinor : (p.campaign?.listPriceMinor ?? null);
              return {
                id: p.id,
                name: p.name,
                description: p.description,
                priceMinor: price,
                listPriceMinor: list,
                campaign: p.campaign?.name ?? null,
                imageUrl: p.image?.url ?? null,
                soldOut: p.stockStatus === 'out_of_stock',
              };
            }),
        }))
        .filter((c) => c.items.length > 0);
    }
    return base;
  }
}
