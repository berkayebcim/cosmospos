import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { roleCreateSchema, roleUpdateSchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { RolesService } from './roles.service.js';

@ApiTags('roles')
@ApiBearerAuth()
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermissions('employee.view')
  list(@CurrentAuth() auth: AuthContext) {
    return this.roles.list(auth);
  }

  @Get('permissions')
  @RequirePermissions('employee.view')
  catalog() {
    return this.roles.permissionCatalog();
  }

  @Post()
  @RequirePermissions('role.manage')
  @ApiZodBody(roleCreateSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(roleCreateSchema)) body: z.infer<typeof roleCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.roles.create(auth, body, meta);
  }

  @Patch(':id')
  @RequirePermissions('role.manage')
  @ApiZodBody(roleUpdateSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(roleUpdateSchema)) body: z.infer<typeof roleUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.roles.update(auth, id, body, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('role.manage')
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.roles.remove(auth, id, meta);
  }
}
