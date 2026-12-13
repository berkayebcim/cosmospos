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
  employeeCreateSchema,
  employeeQuerySchema,
  employeeSummaryQuerySchema,
  employeeUpdateSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod.js';
import { EmployeesService } from './employees.service.js';

@ApiTags('employees')
@ApiBearerAuth()
@Controller('employees')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @RequirePermissions('employee.view')
  @ApiZodQuery(employeeQuerySchema)
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(employeeQuerySchema)) q: z.infer<typeof employeeQuerySchema>,
  ) {
    return this.employees.list(auth, q);
  }

  @Get('directory')
  @RequirePermissions('employee.view')
  directory(@CurrentAuth() auth: AuthContext) {
    return this.employees.directory(auth);
  }

  @Get('summary')
  @RequirePermissions('employee.view')
  @ApiZodQuery(employeeSummaryQuerySchema)
  summary(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(employeeSummaryQuerySchema)) q: z.infer<typeof employeeSummaryQuerySchema>,
  ) {
    return this.employees.summary(auth, q);
  }

  @Get(':id')
  @RequirePermissions('employee.view')
  get(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.employees.get(auth, id);
  }

  @Post()
  @RequirePermissions('employee.manage')
  @ApiZodBody(employeeCreateSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(employeeCreateSchema)) body: z.infer<typeof employeeCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.employees.create(auth, body, meta);
  }

  @Patch(':id')
  @RequirePermissions('employee.manage')
  @ApiZodBody(employeeUpdateSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(employeeUpdateSchema)) body: z.infer<typeof employeeUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.employees.update(auth, id, body, meta);
  }

  @Delete(':id/pin')
  @HttpCode(204)
  @RequirePermissions('employee.manage')
  clearPin(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.employees.clearPin(auth, id, meta);
  }
}
