import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type {
  employeeCreateSchema,
  employeeQuerySchema,
  employeeSummaryQuerySchema,
  employeeUpdateSchema,
} from '@cosmospos/validation';
import type { EmployeeSummary, Paginated } from '@cosmospos/types';
import { AuditService } from '../audit/audit.service.js';
import {
  assertCan,
  branchWhere,
  canAccessBranch,
  tenantOf,
  type AuthContext,
} from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { UsersService } from '../users/users.service.js';

const EMPLOYEE_SELECT = {
  id: true,
  branchId: true,
  userId: true,
  firstName: true,
  lastName: true,
  phone: true,
  position: true,
  hiredAt: true,
  terminatedAt: true,
  isActive: true,
  pinHash: true,
  pinLockedUntil: true,
  createdAt: true,
  updatedAt: true,
  branch: { select: { id: true, name: true } },
  user: { select: { id: true, email: true, username: true, fullName: true, status: true } },
} as const;

type EmployeeRow = Prisma.EmployeeGetPayload<{ select: typeof EMPLOYEE_SELECT }>;

export interface EmployeeView extends Omit<EmployeeRow, 'pinHash' | 'hiredAt' | 'terminatedAt'> {
  hiredAt: string | null;
  terminatedAt: string | null;
  hasPin: boolean;
}

const DIRECTORY_LIMIT = 2000;

const toDate = (d: string | null | undefined) =>
  d === undefined ? undefined : d === null ? null : new Date(`${d}T00:00:00.000Z`);
const fromDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Staff cards (employees). A card may be linked to a login account of the same tenant. */
@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
  ) {}

  /**
   * One row per person for the staff screen: a staff card with its sign-in account,
   * a card without an account, or an account without a card. Staff lists are small,
   * so this returns everyone in the caller's branch scope (capped) and the screen
   * filters locally.
   */
  async directory(auth: AuthContext) {
    const tenantId = tenantOf(auth);
    const [cards, accounts] = await Promise.all([
      this.prisma.withTenant(tenantId, (tx) =>
        tx.employee.findMany({
          where: { tenantId, AND: [branchWhere(auth, 'employee.view')] },
          orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
          take: DIRECTORY_LIMIT,
          select: EMPLOYEE_SELECT,
        }),
      ),
      this.users.list(auth),
    ]);
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    const linked = new Set<string>();
    type Account = (typeof accounts)[number];
    const rows: { id: string; employee: EmployeeView | null; account: Account | null }[] =
      cards.map((card) => {
        const account = card.userId ? (accountById.get(card.userId) ?? null) : null;
        if (account) linked.add(account.id);
        return { id: card.id, employee: view(card), account };
      });
    for (const account of accounts) {
      if (!linked.has(account.id)) rows.push({ id: account.id, employee: null, account });
    }
    return rows;
  }

  async list(
    auth: AuthContext,
    q: z.infer<typeof employeeQuerySchema>,
  ): Promise<Paginated<EmployeeView>> {
    const tenantId = tenantOf(auth);
    if (q.branchId && !canAccessBranch(auth, q.branchId)) {
      return { items: [], page: q.page, pageSize: q.pageSize, total: 0 };
    }
    const scope = branchWhere(auth, 'employee.view');
    const where: Prisma.EmployeeWhereInput = {
      tenantId,
      AND: [
        scope,
        q.branchId ? { branchId: q.branchId } : {},
        q.active === undefined ? {} : { isActive: q.active },
        q.account === 'with' ? { userId: { not: null } } : {},
        q.account === 'without' ? { userId: null } : {},
        q.pin === 'with' ? { pinHash: { not: null } } : {},
        q.pin === 'without' ? { pinHash: null } : {},
        q.search
          ? {
              OR: [
                { firstName: { contains: q.search, mode: 'insensitive' } },
                { lastName: { contains: q.search, mode: 'insensitive' } },
                { position: { contains: q.search, mode: 'insensitive' } },
                { phone: { contains: q.search } },
              ],
            }
          : {},
      ],
    };
    const [rows, total] = await this.prisma.withTenant(
      tenantId,
      async (tx) =>
        [
          await tx.employee.findMany({
            where,
            orderBy: [{ isActive: 'desc' }, { firstName: 'asc' }, { lastName: 'asc' }],
            skip: (q.page - 1) * q.pageSize,
            take: q.pageSize,
            select: EMPLOYEE_SELECT,
          }),
          await tx.employee.count({ where }),
        ] as const,
    );
    return { items: rows.map(view), page: q.page, pageSize: q.pageSize, total };
  }

  /** Counts behind the quick filters of the staff card screen. */
  async summary(
    auth: AuthContext,
    q: z.infer<typeof employeeSummaryQuerySchema>,
  ): Promise<EmployeeSummary> {
    const tenantId = tenantOf(auth);
    const empty = { active: 0, inactive: 0, withAccount: 0, withoutAccount: 0, withPin: 0 };
    if (q.branchId && !canAccessBranch(auth, q.branchId)) return empty;
    const base: Prisma.EmployeeWhereInput = {
      tenantId,
      AND: [branchWhere(auth, 'employee.view'), q.branchId ? { branchId: q.branchId } : {}],
    };
    return this.prisma.withTenant(tenantId, async (tx) => {
      const count = (extra: Prisma.EmployeeWhereInput) =>
        tx.employee.count({ where: { AND: [base, extra] } });
      const [active, inactive, withAccount, withPin] = await Promise.all([
        count({ isActive: true }),
        count({ isActive: false }),
        count({ isActive: true, userId: { not: null } }),
        count({ isActive: true, pinHash: { not: null } }),
      ]);
      return { active, inactive, withAccount, withoutAccount: active - withAccount, withPin };
    });
  }

  async get(auth: AuthContext, id: string): Promise<EmployeeView> {
    const tenantId = tenantOf(auth);
    const row = await this.prisma.withTenant(tenantId, (tx) =>
      this.find(tx, auth, id, 'employee.view'),
    );
    return view(row);
  }

  async create(
    auth: AuthContext,
    input: z.infer<typeof employeeCreateSchema>,
    meta: RequestMeta,
  ): Promise<EmployeeView> {
    const tenantId = tenantOf(auth);
    if (!canAccessBranch(auth, input.branchId)) throw new NotFoundException('Şube bulunamadı.');
    assertCan(auth, 'employee.manage', input.branchId);
    return this.unique(() =>
      this.prisma.withTenant(tenantId, async (tx) => {
        await this.assertBranch(tx, input.branchId);
        if (input.userId) await this.assertUser(tx, tenantId, input.userId);
        const row = await tx.employee.create({
          data: {
            tenantId,
            branchId: input.branchId,
            firstName: input.firstName,
            lastName: input.lastName,
            phone: input.phone ?? null,
            position: input.position ?? null,
            hiredAt: toDate(input.hiredAt) ?? null,
            userId: input.userId ?? null,
          },
          select: EMPLOYEE_SELECT,
        });
        await this.audit.record(tx, {
          tenantId,
          branchId: row.branchId,
          actorUserId: auth.userId,
          action: 'employee.created',
          entityType: 'employee',
          entityId: row.id,
          after: { firstName: row.firstName, lastName: row.lastName, position: row.position },
          meta,
        });
        return view(row);
      }),
    );
  }

  async update(
    auth: AuthContext,
    id: string,
    input: z.infer<typeof employeeUpdateSchema>,
    meta: RequestMeta,
  ): Promise<EmployeeView> {
    const tenantId = tenantOf(auth);
    return this.unique(() =>
      this.prisma.withTenant(tenantId, async (tx) => {
        const before = await this.find(tx, auth, id, 'employee.manage');
        if (input.branchId && input.branchId !== before.branchId) {
          // Moving a card needs manage rights on both branches.
          if (!canAccessBranch(auth, input.branchId))
            throw new NotFoundException('Şube bulunamadı.');
          assertCan(auth, 'employee.manage', input.branchId);
          await this.assertBranch(tx, input.branchId);
        }
        if (input.userId) await this.assertUser(tx, tenantId, input.userId);
        // Termination deactivates the card; re-activation clears the termination date.
        const terminatedAt = toDate(input.terminatedAt);
        const isActive =
          input.isActive ?? (terminatedAt ? false : terminatedAt === null ? true : undefined);
        const row = await tx.employee.update({
          where: { id },
          data: {
            branchId: input.branchId,
            firstName: input.firstName,
            lastName: input.lastName,
            phone: input.phone,
            position: input.position,
            hiredAt: toDate(input.hiredAt),
            userId: input.userId,
            terminatedAt: input.isActive === true ? null : terminatedAt,
            isActive,
            // A deactivated card can no longer unlock shared devices.
            ...(isActive === false
              ? { pinHash: null, pinFailedCount: 0, pinLockedUntil: null }
              : {}),
          },
          select: EMPLOYEE_SELECT,
        });
        await this.audit.record(tx, {
          tenantId,
          branchId: row.branchId,
          actorUserId: auth.userId,
          action:
            isActive === false && before.isActive ? 'employee.deactivated' : 'employee.updated',
          entityType: 'employee',
          entityId: id,
          before: snapshot(before),
          after: snapshot(row),
          meta,
        });
        return view(row);
      }),
    );
  }

  async clearPin(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const row = await this.find(tx, auth, id, 'employee.manage');
      await tx.employee.update({
        where: { id },
        data: { pinHash: null, pinFailedCount: 0, pinLockedUntil: null },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: row.branchId,
        actorUserId: auth.userId,
        action: 'employee.pin_cleared',
        entityType: 'employee',
        entityId: id,
        meta,
      });
    });
  }

  // ------------------------------------------------------------ helpers ---

  private async find(tx: Tx, auth: AuthContext, id: string, permission: string) {
    const row = await tx.employee.findFirst({
      where: { id, tenantId: tenantOf(auth) },
      select: EMPLOYEE_SELECT,
    });
    if (!row || !canAccessBranch(auth, row.branchId)) {
      throw new NotFoundException('Personel bulunamadı.');
    }
    assertCan(auth, permission, row.branchId);
    return row;
  }

  private async assertBranch(tx: Tx, branchId: string) {
    const branch = await tx.branch.findFirst({ where: { id: branchId, deletedAt: null } });
    if (!branch) throw new NotFoundException('Şube bulunamadı.');
  }

  private async assertUser(tx: Tx, tenantId: string, userId: string) {
    const user = await tx.user.findFirst({ where: { id: userId, tenantId, deletedAt: null } });
    if (!user) throw new BadRequestException('Bağlanacak kullanıcı bulunamadı.');
  }

  private async unique<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Bu kullanıcı hesabı zaten başka bir personel kartına bağlı.');
      }
      throw err;
    }
  }
}

function view(row: EmployeeRow): EmployeeView {
  const { pinHash, hiredAt, terminatedAt, ...rest } = row;
  return {
    ...rest,
    hiredAt: fromDate(hiredAt),
    terminatedAt: fromDate(terminatedAt),
    hasPin: Boolean(pinHash),
  };
}

function snapshot(row: EmployeeRow) {
  return {
    branchId: row.branchId,
    firstName: row.firstName,
    lastName: row.lastName,
    position: row.position,
    phone: row.phone,
    userId: row.userId,
    isActive: row.isActive,
    terminatedAt: fromDate(row.terminatedAt),
  };
}
