import { Module } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service.js';
import { OrdersModule } from '../orders/orders.module.js';
import { DeliveryController, DeliveryWebhookController } from './delivery.controller.js';
import { DeliveryService } from './delivery.service.js';
import { DeliverySyncService } from './delivery-sync.service.js';
import { YemeksepetiController } from './yemeksepeti.controller.js';

@Module({
  imports: [OrdersModule],
  controllers: [DeliveryController, DeliveryWebhookController, YemeksepetiController],
  providers: [DeliveryService, DeliverySyncService, NotificationsService],
  exports: [DeliveryService],
})
export class DeliveryModule {}
