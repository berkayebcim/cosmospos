import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type {
  shiftCancelSchema,
  shiftCreateSchema,
  shiftQuerySchema,
  shiftUpdateSchema,
} from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import {
  assertBranchAccess,
  assertCan,
  canAccessBranch,
  tenantOf,
  type AuthContext,
} from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

const SHIFT_SELECT = {
  id: true,
  branchId: true,
  employeeId: true,
  startsAt: true,
  endsAt: true,
  clockInAt: true,
  clockOutAt: true,
  status: true,
  note: true,
  createdAt: true,
  updatedAt: true,
  employee: { select: { id: true, firstName: true, lastName: true, position: true } },
} as const;

type ShiftRow = Prisma.ShiftGetPayload<{ select: typeof SHIFT_SELECT }>;

/** Allowed clock-in window around the planned start. */
const CLOCK_IN_EARLY_MS = 2 * 3_600_000;

/**
 * Shift planning and attendance. Times are stored in UTC; the client renders
 * them in the branch time zone. Overlapping shifts of one employee are rejected.
 */
@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(auth: AuthContext, q: z.infer<typeof shiftQuerySchema>): Promise<ShiftRow[]> {
    const tenantId = tenantOf(auth);
    assertBranchAccess(auth, q.branchId);
    assertCan(auth, 'shift.view', q.branchId);
    return this.prisma.withTenant(tenantId, (tx) =>
      tx.shift.findMany({
        where: {
          tenantId,
          branchId: q.branchId,
          ...(q.employeeId ? { employeeId: q.employeeId } : {}),
          startsAt: { lt: new Date(q.to) },
          endsAt: { gt: new Date(q.from) },
        },
        orderBy: [{ startsAt: 'asc' }],
        take: 2000,
        select: SHIFT_SELECT,
      }),
    );
  }

  async create(auth: AuthContext, input: z.infer<typeof shiftCreateSchema>, meta: RequestMeta) {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const employee = await tx.employee.findFirst({
        where: { id: input.employeeId, tenantId },
      });
      if (!employee || !canAccessBranch(auth, employee.branchId)) {
        throw new NotFoundException('Personel bulunamadı.');
      }
      assertCan(auth, 'shift.manage', employee.branchId);
      if (!employee.isActive) throw new BadRequestException('Pasif personele vardiya atanamaz.');
      const startsAt = new Date(input.startsAt);
      const endsAt = new Date(input.endsAt);
      await this.assertNoOverlap(tx, employee.id, startsAt, endsAt);
      const row = await tx.shift.create({
        data: {
          tenantId,
          branchId: employee.branchId,
          employeeId: employee.id,
          startsAt,
          endsAt,
          note: input.note ?? null,
        },
        select: SHIFT_SELECT,
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: row.branchId,
        actorUserId: auth.userId,
        action: 'shift.created',
        entityType: 'shift',
        entityId: row.id,
        after: { employeeId: row.employeeId, startsAt: iso(startsAt), endsAt: iso(endsAt) },
        meta,
      });
      return row;
    });
  }

  async update(
    auth: AuthContext,
    id: string,
    input: z.infer<typeof shiftUpdateSchema>,
    meta: RequestMeta,
  ) {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const before = await this.find(tx, auth, id, 'shift.manage');
      if (before.status !== 'scheduled') {
        throw new BadRequestException('Yalnızca planlanmış vardiyalar düzenlenebilir.');
      }
      const startsAt = input.startsAt ? new Date(input.startsAt) : before.startsAt;
      const endsAt = input.endsAt ? new Date(input.endsAt) : before.endsAt;
      if (endsAt <= startsAt) throw new BadRequestException('Bitiş, başlangıçtan sonra olmalı.');
      if (endsAt.getTime() - startsAt.getTime() > 24 * 3_600_000) {
        throw new BadRequestException('Bir vardiya en fazla 24 saat olabilir.');
      }
      await this.assertNoOverlap(tx, before.employeeId, startsAt, endsAt, id);
      const row = await tx.shift.update({
        where: { id },
        data: { startsAt, endsAt, note: input.note },
        select: SHIFT_SELECT,
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: row.branchId,
        actorUserId: auth.userId,
        action: 'shift.updated',
        entityType: 'shift',
        entityId: id,
        before: { startsAt: iso(before.startsAt), endsAt: iso(before.endsAt), note: before.note },
        after: { startsAt: iso(startsAt), endsAt: iso(endsAt), note: row.note },
        meta,
      });
      return row;
    });
  }

  async cancel(
    auth: AuthContext,
    id: string,
    input: z.infer<typeof shiftCancelSchema>,
    meta: RequestMeta,
  ) {
    return this.transition(auth, id, 'shift.manage', meta, (s) => {
      if (s.status !== 'scheduled') {
        throw new BadRequestException('Yalnızca planlanmış vardiyalar iptal edilebilir.');
      }
      return {
        data: { status: 'cancelled', note: input.reason ?? s.note },
        action: 'shift.cancelled',
      };
    });
  }

  /** Records attendance. Needs `shift.manage` (a manager or a shared device operator). */
  async clockIn(auth: AuthContext, id: string, meta: RequestMeta) {
    return this.transition(auth, id, 'shift.manage', meta, (s) => {
      if (s.status !== 'scheduled') throw new BadRequestException('Vardiya başlatılamaz.');
      const now = Date.now();
      if (now < s.startsAt.getTime() - CLOCK_IN_EARLY_MS || now > s.endsAt.getTime()) {
        throw new BadRequestException('Giriş yalnızca vardiya saatlerine yakın yapılabilir.');
      }
      return { data: { status: 'active', clockInAt: new Date(now) }, action: 'shift.clock_in' };
    });
  }

  async clockOut(auth: AuthContext, id: string, meta: RequestMeta) {
    return this.transition(auth, id, 'shift.manage', meta, (s) => {
      if (s.status !== 'active') throw new BadRequestException('Vardiya aktif değil.');
      return { data: { status: 'completed', clockOutAt: new Date() }, action: 'shift.clock_out' };
    });
  }

  // ------------------------------------------------------------ helpers ---

  private async transition(
    auth: AuthContext,
    id: string,
    permission: string,
    meta: RequestMeta,
    decide: (s: ShiftRow) => { data: Prisma.ShiftUpdateInput; action: string },
  ) {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const before = await this.find(tx, auth, id, permission);
      const { data, action } = decide(before);
      // Optimistic guard: the status must not have changed since it was read.
      const result = await tx.shift.updateMany({
        where: { id, status: before.status },
        data: data as Prisma.ShiftUpdateManyMutationInput,
      });
      if (result.count !== 1) throw new ConflictException('Vardiya başka bir işlemle değişti.');
      const row = await tx.shift.findFirstOrThrow({ where: { id }, select: SHIFT_SELECT });
      await this.audit.record(tx, {
        tenantId,
        branchId: row.branchId,
        actorUserId: auth.userId,
        action,
        entityType: 'shift',
        entityId: id,
        before: { status: before.status },
        after: { status: row.status },
        meta,
      });
      return row;
    });
  }

  private async find(tx: Tx, auth: AuthContext, id: string, permission: string) {
    const row = await tx.shift.findFirst({
      where: { id, tenantId: tenantOf(auth) },
      select: SHIFT_SELECT,
    });
    if (!row || !canAccessBranch(auth, row.branchId)) {
      throw new NotFoundException('Vardiya bulunamadı.');
    }
    assertCan(auth, permission, row.branchId);
    return row;
  }

  private async assertNoOverlap(
    tx: Tx,
    employeeId: string,
    startsAt: Date,
    endsAt: Date,
    excludeId?: string,
  ) {
    // Serialize planning for one employee so two concurrent requests cannot both pass.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`shifts:${employeeId}`}))`;
    const clash = await tx.shift.findFirst({
      where: {
        employeeId,
        status: { in: ['scheduled', 'active'] },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (clash) throw new ConflictException('Bu personelin aynı saatlerde başka bir vardiyası var.');
  }
}

const iso = (d: Date) => d.toISOString();
