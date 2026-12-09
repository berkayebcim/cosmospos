import { Module } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service.js';
import { OrdersModule } from '../orders/orders.module.js';
import { DeliveryController, DeliveryWebhookController } from './delivery.controller.js';
import { DeliveryService } from './delivery.service.js';

@Module({
  imports: [OrdersModule],
  controllers: [DeliveryController, DeliveryWebhookController],
  providers: [DeliveryService, NotificationsService],
})
export class DeliveryModule {}
