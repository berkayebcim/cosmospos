import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { branchCreateSchema, branchUpdateSchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { BranchesService } from './branches.service.js';

@ApiTags('branches')
@ApiBearerAuth()
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  /** Every employee needs their own branches to work (kitchen, waiter, till). */
  @Get()
  list(@CurrentAuth() auth: AuthContext) {
    return this.branches.list(auth);
  }

  @Get(':id')
  @RequirePermissions('branch.view')
  get(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.branches.get(auth, id);
  }

  @Post()
  @RequirePermissions('branch.manage')
  @ApiZodBody(branchCreateSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(branchCreateSchema)) body: z.infer<typeof branchCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.branches.create(auth, body, meta);
  }

  @Patch(':id')
  @RequirePermissions('branch.manage')
  @ApiZodBody(branchUpdateSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(branchUpdateSchema)) body: z.infer<typeof branchUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.branches.update(auth, id, body, meta);
  }
}
