import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

export interface AuditEntry {
  tenantId: string | null;
  branchId?: string | null;
  actorType?: 'user' | 'system' | 'customer' | 'webhook';
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  /** Never include secrets, password hashes or tokens. */
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  meta?: RequestMeta;
}

/** Append-only audit trail (UPDATE/DELETE are rejected by a database trigger). */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Records inside the caller's transaction so the entry commits with the change. */
  async record(tx: Tx, entry: AuditEntry): Promise<void> {
    await tx.auditLog.create({
      data: {
        tenantId: entry.tenantId,
        branchId: entry.branchId ?? null,
        actorType: entry.actorType ?? (entry.actorUserId ? 'user' : 'system'),
        actorUserId: entry.actorUserId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        before: entry.before,
        after: entry.after,
        ipAddress: entry.meta?.ip ?? null,
        userAgent: entry.meta?.userAgent ?? null,
        requestId: entry.meta?.requestId ?? null,
      },
    });
  }

  /** For events with no surrounding transaction (e.g. failed logins). */
  recordSystem(entry: AuditEntry): Promise<void> {
    return this.prisma.withSystem((tx) => this.record(tx, entry));
  }
}
