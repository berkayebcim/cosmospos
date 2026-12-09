import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import type { Paginated } from '@cosmospos/types';
import { auditLogQuerySchema } from '@cosmospos/validation';
import { assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ApiZodQuery, ZodPipe } from '../common/zod.js';
import { PrismaService } from '../prisma/prisma.service.js';

@ApiTags('audit')
@ApiBearerAuth()
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions('audit.view')
  @ApiZodQuery(auditLogQuerySchema)
  async list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(auditLogQuerySchema)) q: z.infer<typeof auditLogQuerySchema>,
  ): Promise<Paginated<unknown>> {
    const tenantId = tenantOf(auth);
    assertCan(auth, 'audit.view', null);
    const where = {
      tenantId,
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.action ? { action: { startsWith: q.action } } : {}),
    };
    const [items, total] = await this.prisma.withTenant(
      tenantId,
      async (tx) =>
        [
          await tx.auditLog.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip: (q.page - 1) * q.pageSize,
            take: q.pageSize,
          }),
          await tx.auditLog.count({ where }),
        ] as const,
    );
    return { items, page: q.page, pageSize: q.pageSize, total };
  }
}
