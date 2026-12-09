import { Module } from '@nestjs/common';
import { TablesModule } from '../tables/tables.module.js';
import { GuestOrdersController } from './guest-orders.controller.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [TablesModule],
  controllers: [OrdersController, GuestOrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
