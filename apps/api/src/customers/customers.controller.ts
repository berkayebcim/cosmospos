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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import {
  customerCreateSchema,
  customerQuerySchema,
  customerUpdateSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod.js';
import { CustomersService } from './customers.service.js';

@ApiTags('customers')
@ApiBearerAuth()
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('customer.view')
  @ApiZodQuery(customerQuerySchema)
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(customerQuerySchema)) q: z.infer<typeof customerQuerySchema>,
  ) {
    return this.customers.list(auth, q);
  }

  @Get(':id')
  @RequirePermissions('customer.view')
  get(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.customers.get(auth, id);
  }

  @Post()
  @RequirePermissions('customer.manage')
  @ApiZodBody(customerCreateSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(customerCreateSchema)) body: z.infer<typeof customerCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.customers.create(auth, body, meta);
  }

  @Patch(':id')
  @RequirePermissions('customer.manage')
  @ApiZodBody(customerUpdateSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(customerUpdateSchema)) body: z.infer<typeof customerUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.customers.update(auth, id, body, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('customer.manage')
  anonymize(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.customers.anonymize(auth, id, meta);
  }
}
