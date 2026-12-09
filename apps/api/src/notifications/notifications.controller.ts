import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { notificationQuerySchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth } from '../auth/decorators.js';
import { ApiZodQuery, ZodPipe } from '../common/zod.js';
import { NotificationsService } from './notifications.service.js';

/** A user's own notifications: no extra permission beyond being signed in. */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiZodQuery(notificationQuerySchema)
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(notificationQuerySchema)) q: z.infer<typeof notificationQuerySchema>,
  ) {
    return this.notifications.list(auth, q);
  }

  @Post('read-all')
  @HttpCode(200)
  readAll(@CurrentAuth() auth: AuthContext) {
    return this.notifications.markAllRead(auth);
  }

  @Post(':id/read')
  @HttpCode(204)
  read(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<void> {
    return this.notifications.markRead(auth, id);
  }
}
