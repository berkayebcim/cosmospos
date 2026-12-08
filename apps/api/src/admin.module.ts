import { Module } from '@nestjs/common';
import { AuditLogsController } from './audit/audit-logs.controller.js';
import { BranchesController } from './branches/branches.controller.js';
import { BranchesService } from './branches/branches.service.js';
import { EmployeePinController } from './employees/employee-pin.controller.js';
import { EmployeePinService } from './employees/employee-pin.service.js';
import { PlatformController } from './platform/platform.controller.js';
import { PlatformService } from './platform/platform.service.js';
import { RolesController } from './roles/roles.controller.js';
import { RolesService } from './roles/roles.service.js';
import { EntitlementsService } from './tenancy/entitlements.service.js';
import { UsersController } from './users/users.controller.js';
import { UsersService } from './users/users.service.js';

/** Tenant and platform administration (Phase 2). */
@Module({
  controllers: [
    BranchesController,
    UsersController,
    RolesController,
    AuditLogsController,
    EmployeePinController,
    PlatformController,
  ],
  providers: [
    BranchesService,
    UsersService,
    RolesService,
    EmployeePinService,
    PlatformService,
    EntitlementsService,
  ],
})
export class AdminModule {}
