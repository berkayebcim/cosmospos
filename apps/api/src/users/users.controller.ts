import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import {
  createStaffAccountSchema,
  inviteUserSchema,
  setUserPasswordSchema,
  setUserRolesSchema,
  updateUserSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { UsersService } from './users.service.js';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('employee.view')
  list(@CurrentAuth() auth: AuthContext) {
    return this.users.list(auth);
  }

  /** Creates an invited user and returns a one-time invitation link to share. */
  @Post('invitations')
  @RequirePermissions('employee.manage')
  @ApiZodBody(inviteUserSchema)
  invite(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(inviteUserSchema)) body: z.infer<typeof inviteUserSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.invite(auth, body, meta);
  }

  /** Creates a staff profile with a duty, a username and a password (no e-mail). */
  @Post('staff-accounts')
  @RequirePermissions('employee.manage')
  @RateLimit({ name: 'staff-account', limit: 30, windowMs: 60_000, by: 'ip' })
  @ApiZodBody(createStaffAccountSchema)
  createStaffAccount(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(createStaffAccountSchema)) body: z.infer<typeof createStaffAccountSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.createStaffAccount(auth, body, meta);
  }

  /** New password for a username profile; signs it out everywhere. */
  @Put(':id/password')
  @RequirePermissions('employee.manage')
  @RateLimit({ name: 'staff-password', limit: 20, windowMs: 60_000, by: 'ip' })
  @ApiZodBody(setUserPasswordSchema)
  setPassword(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(setUserPasswordSchema)) body: z.infer<typeof setUserPasswordSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.setPassword(auth, id, body.password, meta);
  }

  @Patch(':id')
  @RequirePermissions('employee.manage')
  @ApiZodBody(updateUserSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateUserSchema)) body: z.infer<typeof updateUserSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.update(auth, id, body, meta);
  }

  @Put(':id/roles')
  @RequirePermissions('employee.manage')
  @ApiZodBody(setUserRolesSchema)
  setRoles(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(setUserRolesSchema)) body: z.infer<typeof setUserRolesSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.setRoles(auth, id, body.assignments, meta);
  }

  @Post(':id/invitation-link')
  @HttpCode(200)
  @RequirePermissions('employee.manage')
  reissueInvitation(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.issueLink(auth, id, 'invitation', meta);
  }

  @Post(':id/password-reset-link')
  @HttpCode(200)
  @RequirePermissions('employee.manage')
  passwordResetLink(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.issueLink(auth, id, 'password_reset', meta);
  }
}
