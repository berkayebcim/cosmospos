import { Module } from '@nestjs/common';
import { TablesModule } from '../tables/tables.module.js';
import { GuestCallsController, ServiceController } from './service.controller.js';
import { ServiceService } from './service.service.js';

@Module({
  imports: [TablesModule],
  controllers: [ServiceController, GuestCallsController],
  providers: [ServiceService],
})
export class ServiceModule {}
