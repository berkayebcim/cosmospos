import { DynamicModule, Module } from '@nestjs/common';
import { AdminModule } from './admin.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AppConfigModule } from './config/config.module.js';
import type { ApiEnv } from './config/env.js';
import { FilesModule } from './files/files.module.js';
import { HealthModule } from './health/health.module.js';
import { MailModule } from './mail/mail.module.js';
import { MenuModule } from './menu/menu.module.js';
import { TablesModule } from './tables/tables.module.js';
import { DeliveryModule } from './delivery/delivery.module.js';
import { CampaignsModule } from './campaigns/campaigns.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { KitchenModule } from './kitchen/kitchen.module.js';
import { ServiceModule } from './service/service.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { EntitlementsModule } from './tenancy/entitlements.module.js';
import { FiscalModule } from './fiscal/fiscal.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PosModule } from './pos/pos.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RateLimitModule } from './rate-limit/rate-limit.module.js';

@Module({})
export class AppModule {
  static forRoot(env: ApiEnv): DynamicModule {
    return {
      module: AppModule,
      imports: [
        MailModule,
        AppConfigModule.forRoot(env),
        PrismaModule,
        RateLimitModule,
        AuditModule,
        AuthModule,
        HealthModule,
        FilesModule,
        MenuModule,
        TablesModule,
        OrdersModule,
        DeliveryModule,
        CampaignsModule,
        KitchenModule,
        ServiceModule,
        PaymentsModule,
        FiscalModule,
        PosModule,
        InventoryModule,
        ReportsModule,
        EntitlementsModule,
        AdminModule,
      ],
    };
  }
}
