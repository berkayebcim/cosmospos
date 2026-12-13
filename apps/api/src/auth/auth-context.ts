import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { StaffPortal } from '@cosmospos/shared';

/** Authenticated principal resolved from the access token AND the database on every request. */
export interface AuthContext {
  userId: string;
  /** Null for a staff profile that signs in with a username. */
  email: string | null;
  /** NULL for platform administrators. */
  tenantId: string | null;
  sessionId: string;
  /** Login the session came from; staff portals narrow the permissions below. */
  portal: StaffPortal;
  isPlatformAdmin: boolean;
  /** Union of permissions across all role assignments. */
  permissions: ReadonlySet<string>;
  /** Permissions per branch; key '*' holds tenant-wide assignments. */
  branchPermissions: ReadonlyMap<string, ReadonlySet<string>>;
  branchScope: 'all' | readonly string[];
}

export const ALL_BRANCHES = '*';

/** Whether the principal holds `permission`, optionally for a specific branch. */
export function can(ctx: AuthContext, permission: string, branchId?: string | null): boolean {
  if (branchId === undefined) return ctx.permissions.has(permission);
  if (ctx.branchPermissions.get(ALL_BRANCHES)?.has(permission)) return true;
  if (branchId === null) return false; // tenant-wide action needs a tenant-wide grant
  return ctx.branchPermissions.get(branchId)?.has(permission) ?? false;
}

export function assertCan(ctx: AuthContext, permission: string, branchId?: string | null): void {
  if (!can(ctx, permission, branchId)) {
    throw new ForbiddenException('Bu işlem için yetkiniz yok.');
  }
}

export function canAccessBranch(ctx: AuthContext, branchId: string): boolean {
  return ctx.branchScope === 'all' || ctx.branchScope.includes(branchId);
}

/**
 * Branch-scoped users get 404 (not 403) for branches outside their scope, so
 * the existence of other branches is not disclosed.
 */
export function assertBranchAccess(ctx: AuthContext, branchId: string): void {
  if (!canAccessBranch(ctx, branchId)) throw new NotFoundException('Şube bulunamadı.');
}

/** Tenant id of the principal; platform administrators have no tenant scope. */
export function tenantOf(ctx: AuthContext): string {
  if (!ctx.tenantId) {
    throw new ForbiddenException('Bu işlem bir işletme hesabı gerektirir.');
  }
  return ctx.tenantId;
}

/** Branches where the principal holds `permission`: 'all' for a tenant-wide grant. */
export function branchesWith(ctx: AuthContext, permission: string): 'all' | string[] {
  if (ctx.branchPermissions.get(ALL_BRANCHES)?.has(permission)) return 'all';
  const ids: string[] = [];
  for (const [branchId, perms] of ctx.branchPermissions) {
    if (branchId !== ALL_BRANCHES && perms.has(permission)) ids.push(branchId);
  }
  return ids;
}

/** Prisma `where` fragment restricting `branchId` to branches with `permission`. */
export function branchWhere(ctx: AuthContext, permission: string): { branchId?: { in: string[] } } {
  const scope = branchesWith(ctx, permission);
  return scope === 'all' ? {} : { branchId: { in: scope } };
}
