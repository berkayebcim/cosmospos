import { Module } from '@nestjs/common';
import { BranchMenuService } from './branch-menu.service.js';
import { CategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';
import { ModifierGroupsController } from './modifier-groups.controller.js';
import { ModifierGroupsService } from './modifier-groups.service.js';
import { ProductCsvService } from './product-csv.service.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';

@Module({
  controllers: [CategoriesController, ModifierGroupsController, ProductsController],
  providers: [
    CategoriesService,
    ModifierGroupsService,
    ProductsService,
    ProductCsvService,
    BranchMenuService,
  ],
  exports: [BranchMenuService, ProductsService],
})
export class MenuModule {}
