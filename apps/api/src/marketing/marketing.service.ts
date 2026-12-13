import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { API_ENV, type ApiEnv } from '../config/env.js';
import type { z } from 'zod';
import type { DemoRequestView, Paginated, PlanView } from '@cosmospos/types';
import type {
  demoRequestQuerySchema,
  demoRequestSchema,
  demoRequestUpdateSchema,
} from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import type { DemoRequest } from '../generated/prisma/client.js';
import { MailService } from '../mail/mail.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SubscriptionsService } from '../subscriptions/subscriptions.service.js';

const view = (d: DemoRequest): DemoRequestView => ({
  id: d.id,
  fullName: d.fullName,
  companyName: d.companyName,
  email: d.email,
  phone: d.phone,
  branchCount: d.branchCount,
  message: d.message,
  status: d.status,
  kvkkConsentAt: d.kvkkConsentAt.toISOString(),
  createdAt: d.createdAt.toISOString(),
});

/** Public marketing site: published plans and demo requests (platform follow-up). */
@Injectable()
export class MarketingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    private readonly subs: SubscriptionsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  publicPlans(): Promise<PlanView[]> {
    return this.subs.publicPlans();
  }

  /** Stores the request and notifies platform staff. Bots filling the honeypot get the same answer. */
  async createDemoRequest(
    input: z.infer<typeof demoRequestSchema>,
    meta: RequestMeta,
  ): Promise<{ received: true }> {
    if (input.website) return { received: true };
    const { row, staff } = await this.prisma.withSystem(async (tx) => {
      const row = await tx.demoRequest.create({
        data: {
          fullName: input.fullName,
          companyName: input.companyName,
          email: input.email.toLowerCase(),
          phone: input.phone,
          branchCount: input.branchCount,
          message: input.message,
          kvkkConsentAt: new Date(),
          ipAddress: meta.ip,
        },
      });
      const staff = await tx.user.findMany({
        where: {
          tenantId: null,
          status: 'active',
          deletedAt: null,
          userRoles: {
            some: {
              role: {
                tenantId: null,
                permissions: { some: { permission: { key: 'platform.tenants.manage' } } },
              },
            },
          },
        },
        select: { id: true, email: true },
      });
      await this.notifications.notifyUsers(
        tx,
        staff.map((s) => s.id),
        {
          tenantId: null,
          type: 'system',
          title: `Yeni demo talebi: ${row.companyName}`,
          body: row.branchCount ? `${row.branchCount} şube` : null,
          data: { href: '/admin/demo-requests' },
        },
      );
      return { row, staff };
    });
    const admin = `${this.env.APP_PUBLIC_URL.replace(/\/+$/, '')}/admin/demo-requests`;
    // Contact details stay in the panel; the mail only says a request is waiting.
    await Promise.all(
      staff.flatMap((s) =>
        !s.email
          ? []
          : this.mail.send({
              to: s.email,
              subject: `Yeni demo talebi: ${row.companyName}`,
              lines: [
                `${row.companyName} demo talep etti${row.branchCount ? ` (${row.branchCount} şube)` : ''}.`,
                'Talep sahibinin iletişim bilgileri platform panelindedir.',
              ],
              link: { label: 'Talebi aç', url: admin },
            }),
      ),
    );
    return { received: true };
  }

  async list(q: z.infer<typeof demoRequestQuerySchema>): Promise<Paginated<DemoRequestView>> {
    const where = q.status ? { status: q.status } : {};
    const [rows, total] = await this.prisma.withSystem((tx) =>
      Promise.all([
        tx.demoRequest.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
        }),
        tx.demoRequest.count({ where }),
      ]),
    );
    return { items: rows.map(view), page: q.page, pageSize: q.pageSize, total };
  }

  async update(
    auth: AuthContext,
    id: string,
    input: z.infer<typeof demoRequestUpdateSchema>,
    meta: RequestMeta,
  ): Promise<DemoRequestView> {
    return this.prisma.withSystem(async (tx) => {
      const before = await tx.demoRequest.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Talep bulunamadı.');
      const row = await tx.demoRequest.update({ where: { id }, data: { status: input.status } });
      await this.audit.record(tx, {
        tenantId: null,
        actorUserId: auth.userId,
        action: 'platform.demo_request.updated',
        entityType: 'demo_request',
        entityId: id,
        before: { status: before.status },
        after: { status: row.status },
        meta,
      });
      return view(row);
    });
  }
}
