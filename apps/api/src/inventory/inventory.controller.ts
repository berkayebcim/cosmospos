import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import {
  inventoryItemSchema,
  inventoryListQuerySchema,
  recipeNutritionQuerySchema,
  recipeSaveSchema,
  stockMinimumSchema,
  stockMovementCreateSchema,
  stockMovementQuerySchema,
  stockQuerySchema,
  stockTransferSchema,
  supplierSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequireModule, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { InventoryService } from './inventory.service.js';

const uuid = () => new ParseUUIDPipe();

@ApiTags('inventory')
@ApiBearerAuth()
@RequireModule('module.stock')
@Controller()
export class InventoryController {
  constructor(private readonly inv: InventoryService) {}

  @Get('suppliers')
  @RequirePermissions('stock.view')
  suppliers(@CurrentAuth() auth: AuthContext) {
    return this.inv.suppliers(auth);
  }

  @Post('suppliers')
  @RequirePermissions('supplier.manage')
  @ApiZodBody(supplierSchema)
  createSupplier(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(supplierSchema)) body: z.infer<typeof supplierSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.inv.saveSupplier(auth, null, body, meta);
  }

  @Patch('suppliers/:id')
  @RequirePermissions('supplier.manage')
  @ApiZodBody(supplierSchema)
  updateSupplier(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid()) id: string,
    @Body(new ZodPipe(supplierSchema)) body: z.infer<typeof supplierSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.inv.saveSupplier(auth, id, body, meta);
  }

  @Get('inventory-items')
  @RequirePermissions('stock.view')
  items(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(inventoryListQuerySchema)) q: z.infer<typeof inventoryListQuerySchema>,
  ) {
    return this.inv.items(auth, q);
  }

  @Post('inventory-items')
  @RequirePermissions('stock.manage')
  @ApiZodBody(inventoryItemSchema)
  createItem(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(inventoryItemSchema)) body: z.infer<typeof inventoryItemSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.inv.saveItem(auth, null, body, meta);
  }

  @Patch('inventory-items/:id')
  @RequirePermissions('stock.manage')
  @ApiZodBody(inventoryItemSchema)
  updateItem(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid()) id: string,
    @Body(new ZodPipe(inventoryItemSchema)) body: z.infer<typeof inventoryItemSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.inv.saveItem(auth, id, body, meta);
  }

  @Get('branches/:branchId/stock')
  @RequirePermissions('stock.view')
  stock(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', uuid()) branchId: string,
    @Query(new ZodPipe(stockQuerySchema)) q: z.infer<typeof stockQuerySchema>,
  ) {
    return this.inv.branchStock(auth, branchId, q);
  }

  @Patch('branches/:branchId/stock/:itemId')
  @RequirePermissions('stock.manage')
  @ApiZodBody(stockMinimumSchema)
  minimum(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', uuid()) branchId: string,
    @Param('itemId', uuid()) itemId: string,
    @Body(new ZodPipe(stockMinimumSchema)) body: z.infer<typeof stockMinimumSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.inv.setMinimum(auth, branchId, itemId, body.minimumQuantity, meta);
  }

  @Post('branches/:branchId/stock/movements')
  @HttpCode(200)
  @RequirePermissions('stock.manage')
  @ApiZodBody(stockMovementCreateSchema)
  move(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', uuid()) branchId: string,
    @Body(new ZodPipe(stockMovementCreateSchema)) body: z.infer<typeof stockMovementCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.inv.createMovement(auth, branchId, body, meta);
  }

  @Post('branches/:branchId/stock/transfers')
  @HttpCode(200)
  @RequirePermissions('stock.manage')
  @ApiZodBody(stockTransferSchema)
  transfer(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', uuid()) branchId: string,
    @Body(new ZodPipe(stockTransferSchema)) body: z.infer<typeof stockTransferSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.inv.transfer(auth, branchId, body, meta);
  }

  @Get('branches/:branchId/stock/movements')
  @RequirePermissions('stock.view')
  movements(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', uuid()) branchId: string,
    @Query(new ZodPipe(stockMovementQuerySchema)) q: z.infer<typeof stockMovementQuerySchema>,
  ) {
    return this.inv.movements(auth, branchId, q);
  }

  @Get('recipes')
  @RequirePermissions('stock.view')
  recipes(@CurrentAuth() auth: AuthContext) {
    return this.inv.recipes(auth);
  }

  @Get('products/:productId/recipe')
  @RequirePermissions('stock.view')
  recipe(@CurrentAuth() auth: AuthContext, @Param('productId', uuid()) productId: string) {
    return this.inv.recipe(auth, productId);
  }

  @Get('products/:productId/recipe-nutrition')
  @RequirePermissions('stock.view')
  recipeNutrition(
    @CurrentAuth() auth: AuthContext,
    @Param('productId', uuid()) productId: string,
    @Query(new ZodPipe(recipeNutritionQuerySchema)) q: z.infer<typeof recipeNutritionQuerySchema>,
  ) {
    return this.inv.recipeNutrition(auth, productId, q.variantId ?? null);
  }

  /** Writes the recipe-computed nutrition and allergens to the product label. */
  @Post('products/:productId/recipe-nutrition/apply')
  @HttpCode(200)
  @RequirePermissions('product.edit')
  applyRecipeNutrition(
    @CurrentAuth() auth: AuthContext,
    @Param('productId', uuid()) productId: string,
    @Query(new ZodPipe(recipeNutritionQuerySchema)) q: z.infer<typeof recipeNutritionQuerySchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.inv.applyRecipeNutrition(auth, productId, q.variantId ?? null, meta);
  }

  @Put('products/:productId/recipe')
  @RequirePermissions('recipe.manage')
  @ApiZodBody(recipeSaveSchema)
  saveRecipe(
    @CurrentAuth() auth: AuthContext,
    @Param('productId', uuid()) productId: string,
    @Body(new ZodPipe(recipeSaveSchema)) body: z.infer<typeof recipeSaveSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.inv.saveRecipe(auth, productId, body, meta);
  }
}
