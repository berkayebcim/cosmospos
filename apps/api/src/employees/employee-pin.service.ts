import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { assertCan, canAccessBranch, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hashSecret, verifySecret } from '../security/password.js';

export const MAX_PIN_FAILURES = 5;
export const PIN_LOCK_MS = 15 * 60 * 1000;
const INVALID_PIN = 'PIN hatalı veya geçici olarak kilitli.';

/**
 * Short staff PINs for quick operator switching on shared POS / KDS devices.
 * A PIN never replaces a login: it is verified on a device that already holds
 * an authenticated session, within that session's tenant and branch scope.
 * PINs are low-entropy, so they are hashed with Argon2id and locked after
 * repeated failures. (Operator switching UI: Phase 7/9.)
 */
@Injectable()
export class EmployeePinService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async setPin(
    auth: AuthContext,
    employeeId: string,
    pin: string,
    meta: RequestMeta,
  ): Promise<void> {
    const tenantId = tenantOf(auth);
    const pinHash = await hashSecret(pin);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const employee = await tx.employee.findFirst({ where: { id: employeeId, isActive: true } });
      if (!employee || !canAccessBranch(auth, employee.branchId)) {
        throw new NotFoundException('Personel bulunamadı.');
      }
      assertCan(auth, 'employee.manage', employee.branchId);
      await tx.employee.update({
        where: { id: employeeId },
        data: { pinHash, pinFailedCount: 0, pinLockedUntil: null },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: employee.branchId,
        actorUserId: auth.userId,
        action: 'employee.pin_set',
        entityType: 'employee',
        entityId: employeeId,
        meta,
      });
    });
  }

  async verifyPin(auth: AuthContext, employeeId: string, pin: string, meta: RequestMeta) {
    const tenantId = tenantOf(auth);
    const employee = await this.prisma.withTenant(tenantId, (tx) =>
      tx.employee.findFirst({ where: { id: employeeId, isActive: true } }),
    );
    if (!employee || !canAccessBranch(auth, employee.branchId)) {
      throw new NotFoundException('Personel bulunamadı.');
    }
    const locked = employee.pinLockedUntil && employee.pinLockedUntil > new Date();
    const ok = !locked && employee.pinHash ? await verifySecret(employee.pinHash, pin) : false;

    await this.prisma.withTenant(tenantId, async (tx) => {
      if (ok) {
        await tx.employee.update({
          where: { id: employeeId },
          data: { pinFailedCount: 0, pinLockedUntil: null },
        });
      } else if (!locked) {
        const failed = employee.pinFailedCount + 1;
        const lock = failed >= MAX_PIN_FAILURES;
        await tx.employee.update({
          where: { id: employeeId },
          data: {
            pinFailedCount: lock ? 0 : failed,
            pinLockedUntil: lock ? new Date(Date.now() + PIN_LOCK_MS) : null,
          },
        });
      }
      await this.audit.record(tx, {
        tenantId,
        branchId: employee.branchId,
        actorUserId: auth.userId,
        action: ok ? 'employee.pin_verified' : 'employee.pin_failed',
        entityType: 'employee',
        entityId: employeeId,
        meta,
      });
    });
    if (!ok) throw new UnauthorizedException(INVALID_PIN);
    return {
      employeeId: employee.id,
      branchId: employee.branchId,
      fullName: `${employee.firstName} ${employee.lastName}`,
    };
  }
}
