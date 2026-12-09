import { Module } from '@nestjs/common';
import { PublicMenuController } from './public-menu.controller.js';
import { PublicMenuService } from './public-menu.service.js';
import { TablesController } from './tables.controller.js';
import { TableTransferService } from './table-transfer.js';
import { TablesService } from './tables.service.js';

@Module({
  controllers: [TablesController, PublicMenuController],
  providers: [TablesService, PublicMenuService, TableTransferService],
  exports: [TablesService, PublicMenuService],
})
export class TablesModule {}
