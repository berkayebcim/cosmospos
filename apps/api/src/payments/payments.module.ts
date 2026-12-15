import { Module } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service.js';
import { TablesModule } from '../tables/tables.module.js';
import { PaymentAccountsService } from './payment-accounts.service.js';
import {
  GuestPaymentsController,
  PaymentAccountsController,
  PaymentCallbacksController,
} from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

@Module({
  imports: [TablesModule],
  controllers: [PaymentAccountsController, GuestPaymentsController, PaymentCallbacksController],
  providers: [PaymentsService, PaymentAccountsService, NotificationsService],
  exports: [PaymentsService, PaymentAccountsService],
})
export class PaymentsModule {}
