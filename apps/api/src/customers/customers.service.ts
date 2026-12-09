import { Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { Paginated } from '@cosmospos/types';
import type {
  customerCreateSchema,
  customerQuerySchema,
  customerUpdateSchema,
} from '@cosmospos/validation';
import { customerStats } from './customer-stats.js';
import { AuditService } from '../audit/audit.service.js';
import { tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

const CUSTOMER_SELECT = {
  id: true,
  fullName: true,
  phone: true,
  email: true,
  notes: true,
  kvkkNoticeAcceptedAt: true,
  marketingConsentAt: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { orders: true } },
} as const;

type CustomerRow = Prisma.CustomerGetPayload<{ select: typeof CUSTOMER_SELECT }>;

/**
 * Customer cards (tenant-wide). Personal data is kept to a minimum; consent
 * is stored as timestamps. Erasure anonymizes the card instead of deleting it
 * so that orders and financial records keep their reference (KVKK erasure
 * request; legal retention rules for financial data are confirmed in OI-23).
 */
@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(
    auth: AuthContext,
    q: z.infer<typeof customerQuerySchema>,
  ): Promise<Paginated<unknown>> {
    const tenantId = tenantOf(auth);
    const where: Prisma.CustomerWhereInput = {
      tenantId,
      deletedAt: null,
      ...(q.search
        ? {
            OR: [
              { fullName: { contains: q.search, mode: 'insensitive' } },
              { email: { contains: q.search.toLowerCase() } },
              { phone: { contains: q.search } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.prisma.withTenant(
      tenantId,
      async (tx) =>
        [
          await tx.customer.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip: (q.page - 1) * q.pageSize,
            take: q.pageSize,
            select: CUSTOMER_SELECT,
          }),
          await tx.customer.count({ where }),
        ] as const,
    );
    return { items: rows.map(view), page: q.page, pageSize: q.pageSize, total };
  }

  async get(auth: AuthContext, id: string) {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const row = view(await this.find(tx, tenantId, id));
      const s = await customerStats(tx, id);
      return {
        ...row,
        stats: {
          ...s,
          averageMinor: s.visits ? Math.round(s.spentMinor / s.visits) : 0,
        },
      };
    });
  }

  async create(auth: AuthContext, input: z.infer<typeof customerCreateSchema>, meta: RequestMeta) {
    const tenantId = tenantOf(auth);
    const now = new Date();
    return this.prisma.withTenant(tenantId, async (tx) => {
      const row = await tx.customer.create({
        data: {
          tenantId,
          fullName: input.fullName ?? null,
          phone: input.phone ?? null,
          email: input.email ?? null,
          notes: input.notes ?? null,
          kvkkNoticeAcceptedAt: input.kvkkNoticeAccepted ? now : null,
          marketingConsentAt: input.marketingConsent ? now : null,
        },
        select: CUSTOMER_SELECT,
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'customer.created',
        entityType: 'customer',
        entityId: row.id,
        // No personal data in the audit trail.
        after: {
          kvkkNotice: Boolean(row.kvkkNoticeAcceptedAt),
          marketing: Boolean(row.marketingConsentAt),
        },
        meta,
      });
      return view(row);
    });
  }

  async update(
    auth: AuthContext,
    id: string,
    input: z.infer<typeof customerUpdateSchema>,
    meta: RequestMeta,
  ) {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const before = await this.find(tx, tenantId, id);
      const now = new Date();
      const row = await tx.customer.update({
        where: { id },
        data: {
          fullName: input.fullName,
          phone: input.phone,
          email: input.email,
          notes: input.notes,
          ...(input.kvkkNoticeAccepted === undefined
            ? {}
            : {
                kvkkNoticeAcceptedAt: input.kvkkNoticeAccepted
                  ? (before.kvkkNoticeAcceptedAt ?? now)
                  : null,
              }),
          ...(input.marketingConsent === undefined
            ? {}
            : {
                marketingConsentAt: input.marketingConsent
                  ? (before.marketingConsentAt ?? now)
                  : null,
              }),
        },
        select: CUSTOMER_SELECT,
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'customer.updated',
        entityType: 'customer',
        entityId: id,
        before: { marketing: Boolean(before.marketingConsentAt) },
        after: { fields: Object.keys(input), marketing: Boolean(row.marketingConsentAt) },
        meta,
      });
      return view(row);
    });
  }

  /** KVKK erasure: personal fields are cleared, the anonymous card stays for order history. */
  async anonymize(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      await this.find(tx, tenantId, id);
      await tx.customer.update({
        where: { id },
        data: {
          fullName: null,
          phone: null,
          email: null,
          notes: null,
          marketingConsentAt: null,
          deletedAt: new Date(),
        },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'customer.anonymized',
        entityType: 'customer',
        entityId: id,
        meta,
      });
    });
  }

  private async find(tx: Tx, tenantId: string, id: string) {
    const row = await tx.customer.findFirst({
      where: { id, tenantId, deletedAt: null },
      select: CUSTOMER_SELECT,
    });
    if (!row) throw new NotFoundException('Müşteri bulunamadı.');
    return row;
  }
}

function view(row: CustomerRow) {
  const { _count, ...rest } = row;
  return { ...rest, orderCount: _count.orders };
}
