import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';
import { SupplierLedgerController } from './supplier-ledger.controller.js';
import { SupplierLedgerService } from './supplier-ledger.service.js';

@Module({
  controllers: [SupplierLedgerController, InventoryController],
  providers: [InventoryService, SupplierLedgerService],
})
export class InventoryModule {}
