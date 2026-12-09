import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import {
  branchProductUpdateSchema,
  productImportQuerySchema,
  productPatchSchema,
  productQuerySchema,
  productSchema,
  reorderSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { BranchMenuService } from './branch-menu.service.js';
import { ProductCsvService } from './product-csv.service.js';
import { ProductsService } from './products.service.js';
import { ImageUpload, type UploadedImage } from './upload.js';

const MAX_CSV_BYTES = 2 * 1024 * 1024;

@ApiTags('menu')
@ApiBearerAuth()
@Controller()
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly csv: ProductCsvService,
    private readonly branchMenu: BranchMenuService,
  ) {}

  @Get('allergens')
  @RequirePermissions('menu.view')
  allergens() {
    return this.products.allergens();
  }

  @Get('products')
  @RequirePermissions('menu.view')
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(productQuerySchema)) q: z.infer<typeof productQuerySchema>,
  ) {
    return this.products.list(auth, q);
  }

  @Get('products/export')
  @RequirePermissions('menu.view')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="cosmospos-menu.csv"')
  @Header('Cache-Control', 'no-store')
  export(@CurrentAuth() auth: AuthContext) {
    return this.csv.export(auth);
  }

  @Post('products/import')
  @RequirePermissions('product.edit')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_CSV_BYTES, files: 1, fields: 0, parts: 2 } }),
  )
  @ApiConsumes('multipart/form-data')
  import(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(productImportQuerySchema)) q: z.infer<typeof productImportQuerySchema>,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.csv.import(auth, file?.buffer, q.dryRun, meta);
  }

  @Post('products')
  @RequirePermissions('product.edit')
  @ApiZodBody(productSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(productSchema)) body: z.infer<typeof productSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.products.create(auth, body, meta);
  }

  @Post('products/reorder')
  @HttpCode(204)
  @RequirePermissions('product.edit')
  @ApiZodBody(reorderSchema)
  reorder(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(reorderSchema)) body: z.infer<typeof reorderSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.products.reorder(auth, body, meta);
  }

  @Get('products/:id')
  @RequirePermissions('menu.view')
  get(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.products.get(auth, id);
  }

  @Put('products/:id')
  @RequirePermissions('product.edit')
  @ApiZodBody(productSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(productSchema)) body: z.infer<typeof productSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.products.update(auth, id, body, meta);
  }

  @Patch('products/:id')
  @RequirePermissions('product.edit')
  @ApiZodBody(productPatchSchema)
  patch(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(productPatchSchema)) body: z.infer<typeof productPatchSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.products.patch(auth, id, body, meta);
  }

  @Delete('products/:id')
  @HttpCode(204)
  @RequirePermissions('product.edit')
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.products.remove(auth, id, meta);
  }

  @Put('products/:id/image')
  @RequirePermissions('product.edit')
  @ImageUpload()
  setImage(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @UploadedFile() file: UploadedImage | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.products.setImage(auth, id, file, meta);
  }

  @Delete('products/:id/image')
  @HttpCode(204)
  @RequirePermissions('product.edit')
  removeImage(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.products.removeImage(auth, id, meta);
  }

  @Get('branches/:branchId/menu')
  @RequirePermissions('menu.view')
  branchMenuGet(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
  ) {
    return this.branchMenu.get(auth, branchId);
  }

  @Put('branches/:branchId/products/:productId')
  @RequirePermissions('product.edit')
  @ApiZodBody(branchProductUpdateSchema)
  branchMenuUpdate(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body(new ZodPipe(branchProductUpdateSchema)) body: z.infer<typeof branchProductUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.branchMenu.update(auth, branchId, productId, body, meta);
  }
}
