import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type { TokenLinkResponse } from '@cosmospos/types';
import type {
  createStaffAccountSchema,
  inviteUserSchema,
  roleAssignmentSchema,
  updateUserSchema,
} from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import {
  assertCan,
  can,
  canAccessBranch,
  tenantOf,
  type AuthContext,
} from '../auth/auth-context.js';
import { SessionService } from '../auth/session.service.js';
import { MailService } from '../mail/mail.service.js';
import { TokenLinkService } from '../auth/token-link.service.js';
import type { RequestMeta } from '../common/request-meta.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { hashSecret } from '../security/password.js';
import { EntitlementsService } from '../tenancy/entitlements.service.js';

type Assignment = z.infer<typeof roleAssignmentSchema>;

const USER_INCLUDE = {
  userRoles: {
    include: {
      role: { select: { id: true, key: true, name: true } },
      branch: { select: { id: true, name: true } },
    },
  },
  employee: { select: { id: true, isActive: true, branch: { select: { name: true } } } },
} as const;

/**
 * Tenant user administration. Privilege rules (docs/security/PERMISSIONS.md):
 *  - you can only grant a role whose every permission you hold yourself at
 *    that scope (tenant-wide or the specific branch);
 *  - you can only manage users whose current roles you could grant;
 *  - you cannot change your own roles or status;
 *  - a tenant always keeps at least one active owner.
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
    private readonly links: TokenLinkService,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
  ) {}

  private view(user: {
    id: string;
    email: string | null;
    username: string | null;
    fullName: string;
    status: string;
    lastLoginAt: Date | null;
    mfaEnabledAt: Date | null;
    createdAt: Date;
    userRoles: {
      branchId: string | null;
      role: { id: string; key: string; name: string };
      branch: { id: string; name: string } | null;
    }[];
    employee: { id: string; isActive: boolean; branch: { name: string } } | null;
  }) {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      fullName: user.fullName,
      status: user.status,
      lastLoginAt: user.lastLoginAt,
      mfaEnabled: user.mfaEnabledAt !== null,
      createdAt: user.createdAt,
      employee: user.employee
        ? {
            id: user.employee.id,
            branchName: user.employee.branch.name,
            isActive: user.employee.isActive,
          }
        : null,
      assignments: user.userRoles.map((ur) => ({
        roleId: ur.role.id,
        roleKey: ur.role.key,
        roleName: ur.role.name,
        branchId: ur.branchId,
        branchName: ur.branch?.name ?? null,
      })),
    };
  }

  async list(auth: AuthContext) {
    const tenantId = tenantOf(auth);
    const users = await this.prisma.withTenant(tenantId, (tx) =>
      tx.user.findMany({
        where: {
          tenantId,
          deletedAt: null,
          ...(auth.branchScope === 'all'
            ? {}
            : { userRoles: { some: { branchId: { in: [...auth.branchScope] } } } }),
        },
        orderBy: { createdAt: 'asc' },
        include: USER_INCLUDE,
      }),
    );
    return users.map((u) => this.view(u));
  }

  // ------------------------------------------------------------ helpers ---

  /** Validates an assignment and that the actor may grant it. */
  private async assertGrantable(tx: Tx, auth: AuthContext, tenantId: string, a: Assignment) {
    const role = await tx.role.findFirst({
      where: { id: a.roleId, OR: [{ tenantId }, { tenantId: null, isSystem: true }] },
      include: { permissions: { include: { permission: true } } },
    });
    if (!role || role.permissions.some((rp) => rp.permission.scope !== 'tenant')) {
      throw new BadRequestException('Geçersiz rol.');
    }
    if (a.branchId) {
      const branch = await tx.branch.findFirst({ where: { id: a.branchId, deletedAt: null } });
      if (!branch || !canAccessBranch(auth, a.branchId)) {
        throw new BadRequestException('Geçersiz şube.');
      }
    }
    assertCan(auth, 'employee.manage', a.branchId);
    const missing = role.permissions.filter((rp) => !can(auth, rp.permission.key, a.branchId));
    if (missing.length) {
      throw new ForbiddenException({
        message: 'Sahip olmadığınız yetkileri içeren bir rol atayamazsınız.',
        details: { code: 'privilege_escalation', missing: missing.map((m) => m.permission.key) },
      });
    }
    return role;
  }

  /** Loads a tenant user the actor is allowed to manage. */
  private async loadManageable(tx: Tx, auth: AuthContext, userId: string) {
    if (userId === auth.userId) {
      throw new ForbiddenException('Kendi hesabınızın rol veya durumunu değiştiremezsiniz.');
    }
    const user = await tx.user.findFirst({
      where: { id: userId, deletedAt: null },
      include: {
        userRoles: {
          include: {
            role: { include: { permissions: { include: { permission: true } } } },
            branch: { select: { id: true, name: true } },
          },
        },
      },
    });
    const visible =
      user &&
      (auth.branchScope === 'all' ||
        user.userRoles.some((ur) => ur.branchId && canAccessBranch(auth, ur.branchId)));
    if (!user || !visible) throw new NotFoundException('Kullanıcı bulunamadı.');
    for (const ur of user.userRoles) {
      const ok =
        can(auth, 'employee.manage', ur.branchId) &&
        ur.role.permissions.every((rp) => can(auth, rp.permission.key, ur.branchId));
      if (!ok) {
        throw new ForbiddenException('Bu kullanıcıyı yönetme yetkiniz yok.');
      }
    }
    return user;
  }

  private async ownerRoleId(tx: Tx): Promise<string> {
    const role = await tx.role.findFirstOrThrow({ where: { tenantId: null, key: 'owner' } });
    return role.id;
  }

  /** Throws if the change would leave the tenant without an active tenant-wide owner. */
  private async assertOwnerRemains(tx: Tx, tenantId: string, excludingUserId: string) {
    const ownerRoleId = await this.ownerRoleId(tx);
    const others = await tx.user.count({
      where: {
        tenantId,
        id: { not: excludingUserId },
        status: 'active',
        deletedAt: null,
        userRoles: { some: { roleId: ownerRoleId, branchId: null } },
      },
    });
    if (others === 0) {
      throw new ConflictException('İşletmede en az bir aktif restoran sahibi kalmalıdır.');
    }
  }

  private async isActiveOwner(
    tx: Tx,
    user: { status: string; userRoles: { roleId: string; branchId: string | null }[] },
  ) {
    const ownerRoleId = await this.ownerRoleId(tx);
    return (
      user.status === 'active' &&
      user.userRoles.some((ur) => ur.roleId === ownerRoleId && ur.branchId === null)
    );
  }

  private dedupe(assignments: Assignment[]): Assignment[] {
    const seen = new Set<string>();
    return assignments.filter((a) => {
      const key = `${a.roleId}:${a.branchId ?? '*'}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  // ------------------------------------------------------------ actions ---

  async invite(auth: AuthContext, input: z.infer<typeof inviteUserSchema>, meta: RequestMeta) {
    const tenantId = tenantOf(auth);
    const assignments = this.dedupe(input.assignments);
    const result = await this.prisma.withTenant(tenantId, async (tx) => {
      for (const a of assignments) await this.assertGrantable(tx, auth, tenantId, a);

      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`users:${tenantId}`}))`;
      const count = await tx.user.count({
        where: { tenantId, deletedAt: null, status: { not: 'disabled' } },
      });
      await this.entitlements.assertWithinLimit(tx, tenantId, 'limit.users', count);

      // E-mail is unique platform-wide (other tenants' users are invisible under
      // RLS, but the unique index still applies).
      const user = await tx.user
        .create({
          data: { tenantId, email: input.email, fullName: input.fullName, status: 'invited' },
        })
        .catch((err: unknown) => {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
            throw new ConflictException('Bu e-posta adresi zaten kayıtlı.');
          }
          throw err;
        });
      await tx.userRole.createMany({
        data: assignments.map((a) => ({ userId: user.id, roleId: a.roleId, branchId: a.branchId })),
      });
      const invitation = await this.links.issueLink(tx, {
        userId: user.id,
        type: 'invitation',
        createdById: auth.userId,
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'user.invited',
        entityType: 'user',
        entityId: user.id,
        after: { email: user.email, assignments },
        meta,
      });
      const saved = await tx.user.findUniqueOrThrow({
        where: { id: user.id },
        include: USER_INCLUDE,
      });
      return { user: this.view(saved), invitation };
    });
    const { url, expiresAt } = result.invitation;
    result.invitation.emailed = await this.mail.tokenLink(
      // Invited users always have an e-mail address.
      result.user.email!,
      'invitation',
      url,
      expiresAt,
    );
    return result;
  }

  /**
   * Creates a ready-to-use staff profile: the manager chooses the duty (role and
   * branch), a username and a password and hands them over. The same grant
   * rules as invitations apply. The duty decides what the profile opens at
   * sign-in (a waiter or kitchen role only its own screen).
   */
  async createStaffAccount(
    auth: AuthContext,
    input: z.infer<typeof createStaffAccountSchema>,
    meta: RequestMeta,
  ) {
    const tenantId = tenantOf(auth);
    const assignments = this.dedupe(input.assignments);
    const passwordHash = await hashSecret(input.password);
    return this.prisma.withTenant(tenantId, async (tx) => {
      for (const a of assignments) await this.assertGrantable(tx, auth, tenantId, a);
      // An owner account carries the whole business: it is invited by e-mail, never handed over.
      const ownerRoleId = await this.ownerRoleId(tx);
      if (assignments.some((a) => a.roleId === ownerRoleId)) {
        throw new BadRequestException('Restoran sahibi hesabı e-posta davetiyle oluşturulur.');
      }

      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`users:${tenantId}`}))`;
      const count = await tx.user.count({
        where: { tenantId, deletedAt: null, status: { not: 'disabled' } },
      });
      await this.entitlements.assertWithinLimit(tx, tenantId, 'limit.users', count);

      const now = new Date();
      // Usernames are unique platform-wide (the index applies across tenants).
      const user = await tx.user
        .create({
          data: {
            tenantId,
            username: input.username,
            fullName: input.fullName,
            passwordHash,
            passwordChangedAt: now,
            status: 'active',
          },
        })
        .catch((err: unknown) => {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
            throw new ConflictException('Bu kullanıcı adı alınmış; başka bir ad seçin.');
          }
          throw err;
        });
      await tx.userRole.createMany({
        data: assignments.map((a) => ({ userId: user.id, roleId: a.roleId, branchId: a.branchId })),
      });
      const employeeId = await this.attachEmployeeCard(tx, auth, tenantId, user.id, input, {
        roleName: await this.roleName(tx, assignments[0]!.roleId),
        branchId: assignments.find((a) => a.branchId)?.branchId ?? null,
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'user.staff_account_created',
        entityType: 'user',
        entityId: user.id,
        // Never the password.
        after: { username: user.username, fullName: user.fullName, assignments, employeeId },
        meta,
      });
      const saved = await tx.user.findUniqueOrThrow({
        where: { id: user.id },
        include: USER_INCLUDE,
      });
      return this.view(saved);
    });
  }

  private async roleName(tx: Tx, roleId: string): Promise<string> {
    return (await tx.role.findUniqueOrThrow({ where: { id: roleId }, select: { name: true } }))
      .name;
  }

  /**
   * Links the new account to an existing staff card, or opens a card for it,
   * so shifts, PIN and reports follow the same person. Returns the card id.
   */
  private async attachEmployeeCard(
    tx: Tx,
    auth: AuthContext,
    tenantId: string,
    userId: string,
    input: z.infer<typeof createStaffAccountSchema>,
    defaults: { roleName: string; branchId: string | null },
  ): Promise<string | null> {
    if (input.employeeId) {
      const card = await tx.employee.findFirst({
        where: { id: input.employeeId, tenantId },
        select: { id: true, branchId: true, userId: true, isActive: true },
      });
      if (!card || !canAccessBranch(auth, card.branchId)) {
        throw new BadRequestException('Personel kartı bulunamadı.');
      }
      assertCan(auth, 'employee.manage', card.branchId);
      if (card.userId) throw new ConflictException('Bu personel kartının zaten giriş hesabı var.');
      if (!card.isActive) throw new BadRequestException('Pasif personel kartına hesap bağlanamaz.');
      await tx.employee.update({ where: { id: card.id }, data: { userId } });
      return card.id;
    }
    if (!input.createEmployeeCard) return null;
    if (!defaults.branchId) {
      throw new BadRequestException('Personel kartı için bir şube seçin.');
    }
    const parts = input.fullName.split(/\s+/);
    const lastName = parts.length > 1 ? parts.pop()! : '';
    const card = await tx.employee.create({
      data: {
        tenantId,
        branchId: defaults.branchId,
        userId,
        firstName: parts.join(' ').slice(0, 80),
        lastName: lastName.slice(0, 80),
        phone: input.phone ?? null,
        position: defaults.roleName.slice(0, 80),
      },
      select: { id: true },
    });
    return card.id;
  }

  /**
   * Sets a new password for a username profile (it has no e-mail for a reset
   * link). Every open session of that profile is signed out.
   */
  async setPassword(auth: AuthContext, userId: string, password: string, meta: RequestMeta) {
    const tenantId = tenantOf(auth);
    const passwordHash = await hashSecret(password);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const user = await this.loadManageable(tx, auth, userId);
      if (!user.username) {
        throw new BadRequestException(
          'E-posta ile giriş yapan kullanıcılar için şifre sıfırlama bağlantısı oluşturun.',
        );
      }
      await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash,
          passwordChangedAt: new Date(),
          failedLoginCount: 0,
          lockedUntil: null,
        },
      });
      await this.sessions.revokeAllForUser(tx, userId, 'password_set_by_manager');
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'user.password_set',
        entityType: 'user',
        entityId: userId,
        meta,
      });
      return { ok: true };
    });
  }

  async update(
    auth: AuthContext,
    userId: string,
    input: z.infer<typeof updateUserSchema>,
    meta: RequestMeta,
  ) {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const user = await this.loadManageable(tx, auth, userId);
      if (input.status && user.status === 'invited') {
        throw new BadRequestException('Davet kabul edilmeden durum değiştirilemez.');
      }
      if (input.status === 'disabled' && (await this.isActiveOwner(tx, user))) {
        await this.assertOwnerRemains(tx, tenantId, user.id);
      }
      const updated = await tx.user.update({
        where: { id: userId },
        data: input,
        include: USER_INCLUDE,
      });
      if (input.status === 'disabled') {
        await this.sessions.revokeAllForUser(tx, userId, 'user_disabled');
      }
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: input.status === 'disabled' ? 'user.disabled' : 'user.updated',
        entityType: 'user',
        entityId: userId,
        before: { fullName: user.fullName, status: user.status },
        after: input,
        meta,
      });
      return this.view(updated);
    });
  }

  async setRoles(auth: AuthContext, userId: string, input: Assignment[], meta: RequestMeta) {
    const tenantId = tenantOf(auth);
    const assignments = this.dedupe(input);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const user = await this.loadManageable(tx, auth, userId);
      for (const a of assignments) await this.assertGrantable(tx, auth, tenantId, a);
      const ownerRoleId = await this.ownerRoleId(tx);
      const staysOwner = assignments.some((a) => a.roleId === ownerRoleId && a.branchId === null);
      if (!staysOwner && (await this.isActiveOwner(tx, user))) {
        await this.assertOwnerRemains(tx, tenantId, user.id);
      }
      await tx.userRole.deleteMany({ where: { userId } });
      await tx.userRole.createMany({
        data: assignments.map((a) => ({ userId, roleId: a.roleId, branchId: a.branchId })),
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'user.roles_changed',
        entityType: 'user',
        entityId: userId,
        before: user.userRoles.map((ur) => ({ roleId: ur.roleId, branchId: ur.branchId })),
        after: assignments,
        meta,
      });
      const saved = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        include: USER_INCLUDE,
      });
      return this.view(saved);
    });
  }

  async issueLink(
    auth: AuthContext,
    userId: string,
    type: 'invitation' | 'password_reset',
    meta: RequestMeta,
  ): Promise<TokenLinkResponse> {
    const tenantId = tenantOf(auth);
    const { link, email } = await this.prisma.withTenant(tenantId, async (tx) => {
      const user = await this.loadManageable(tx, auth, userId);
      if (type === 'invitation' && user.status !== 'invited') {
        throw new BadRequestException('Kullanıcı daveti zaten kabul etmiş.');
      }
      if (type === 'password_reset' && user.status !== 'active') {
        throw new BadRequestException(
          'Yalnızca aktif kullanıcılar için şifre sıfırlama bağlantısı oluşturulabilir.',
        );
      }
      const link = await this.links.issueLink(tx, { userId, type, createdById: auth.userId });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action:
          type === 'invitation' ? 'user.invitation_reissued' : 'user.password_reset_link_issued',
        entityType: 'user',
        entityId: userId,
        meta,
      });
      return { link, email: user.email };
    });
    // A username profile has no e-mail: the manager hands the link over in person.
    link.emailed = email ? await this.mail.tokenLink(email, type, link.url, link.expiresAt) : false;
    return link;
  }
}
