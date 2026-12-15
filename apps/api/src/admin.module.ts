import { Module } from '@nestjs/common';
import { AuditLogsController } from './audit/audit-logs.controller.js';
import { BranchesController } from './branches/branches.controller.js';
import { BranchesService } from './branches/branches.service.js';
import { CustomersController } from './customers/customers.controller.js';
import { CustomersService } from './customers/customers.service.js';
import { EmployeePinController } from './employees/employee-pin.controller.js';
import { EmployeePinService } from './employees/employee-pin.service.js';
import { EmployeesController } from './employees/employees.controller.js';
import { EmployeesService } from './employees/employees.service.js';
import { NotificationsController } from './notifications/notifications.controller.js';
import { NotificationsService } from './notifications/notifications.service.js';
import { DeliveryModule } from './delivery/delivery.module.js';
import { FiscalModule } from './fiscal/fiscal.module.js';
import { MenuModule } from './menu/menu.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PlatformController } from './platform/platform.controller.js';
import {
  PlatformActingService,
  PlatformIntegrationsController,
} from './platform/platform-integrations.controller.js';
import { PlatformService } from './platform/platform.service.js';
import {
  PlatformBillingController,
  SubscriptionController,
} from './subscriptions/subscriptions.controller.js';
import { SubscriptionsService } from './subscriptions/subscriptions.service.js';
import { SupportOverviewService } from './platform/support-overview.service.js';
import { RolesController } from './roles/roles.controller.js';
import { RolesService } from './roles/roles.service.js';
import { ShiftsController } from './shifts/shifts.controller.js';
import { ShiftsService } from './shifts/shifts.service.js';
import { SupportAccessService } from './support/support-access.service.js';
import { TenantSupportAccessController } from './support/tenant-support-access.controller.js';
import { TenantController } from './tenant/tenant.controller.js';
import { TenantService } from './tenant/tenant.service.js';
import { UsersController } from './users/users.controller.js';
import { UsersService } from './users/users.service.js';
import {
  PlatformDemoRequestsController,
  PublicMarketingController,
} from './marketing/marketing.controller.js';
import { MarketingService } from './marketing/marketing.service.js';

/** Tenant and platform administration (Phases 2–3). */
@Module({
  imports: [PaymentsModule, FiscalModule, DeliveryModule, MenuModule],
  controllers: [
    TenantController,
    BranchesController,
    UsersController,
    RolesController,
    EmployeesController,
    EmployeePinController,
    ShiftsController,
    CustomersController,
    NotificationsController,
    TenantSupportAccessController,
    AuditLogsController,
    PlatformController,
    PlatformIntegrationsController,
    PlatformBillingController,
    SubscriptionController,
    PublicMarketingController,
    PlatformDemoRequestsController,
  ],
  providers: [
    TenantService,
    BranchesService,
    UsersService,
    RolesService,
    EmployeesService,
    EmployeePinService,
    ShiftsService,
    CustomersService,
    NotificationsService,
    SupportAccessService,
    SupportOverviewService,
    PlatformService,
    PlatformActingService,
    SubscriptionsService,
    MarketingService,
  ],
})
export class AdminModule {}
