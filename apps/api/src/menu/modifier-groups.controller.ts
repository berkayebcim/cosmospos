import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { modifierGroupSchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { ModifierGroupsService } from './modifier-groups.service.js';

@ApiTags('menu')
@ApiBearerAuth()
@Controller('modifier-groups')
export class ModifierGroupsController {
  constructor(private readonly groups: ModifierGroupsService) {}

  @Get()
  @RequirePermissions('menu.view')
  list(@CurrentAuth() auth: AuthContext) {
    return this.groups.list(auth);
  }

  @Post()
  @RequirePermissions('product.edit')
  @ApiZodBody(modifierGroupSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(modifierGroupSchema)) body: z.infer<typeof modifierGroupSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.groups.create(auth, body, meta);
  }

  @Put(':id')
  @RequirePermissions('product.edit')
  @ApiZodBody(modifierGroupSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(modifierGroupSchema)) body: z.infer<typeof modifierGroupSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.groups.update(auth, id, body, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('product.edit')
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.groups.remove(auth, id, meta);
  }
}
