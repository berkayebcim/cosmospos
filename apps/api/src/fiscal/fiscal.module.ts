import { Module } from '@nestjs/common';
import { FiscalBridgeController, FiscalController } from './fiscal.controller.js';
import { FiscalService } from './fiscal.service.js';

@Module({
  controllers: [FiscalController, FiscalBridgeController],
  providers: [FiscalService],
  exports: [FiscalService],
})
export class FiscalModule {}
