import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UploadedFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { categoryCreateSchema, categoryUpdateSchema, reorderSchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { CategoriesService } from './categories.service.js';
import { ImageUpload, type UploadedImage } from './upload.js';

@ApiTags('menu')
@ApiBearerAuth()
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @RequirePermissions('menu.view')
  list(@CurrentAuth() auth: AuthContext) {
    return this.categories.list(auth);
  }

  @Post()
  @RequirePermissions('category.edit')
  @ApiZodBody(categoryCreateSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(categoryCreateSchema)) body: z.infer<typeof categoryCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.categories.create(auth, body, meta);
  }

  @Post('reorder')
  @HttpCode(204)
  @RequirePermissions('category.edit')
  @ApiZodBody(reorderSchema)
  reorder(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(reorderSchema)) body: z.infer<typeof reorderSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.categories.reorder(auth, body, meta);
  }

  @Patch(':id')
  @RequirePermissions('category.edit')
  @ApiZodBody(categoryUpdateSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(categoryUpdateSchema)) body: z.infer<typeof categoryUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.categories.update(auth, id, body, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('category.edit')
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.categories.remove(auth, id, meta);
  }

  @Put(':id/image')
  @RequirePermissions('category.edit')
  @ImageUpload()
  setImage(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @UploadedFile() file: UploadedImage | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.categories.setImage(auth, id, file, meta);
  }

  @Delete(':id/image')
  @HttpCode(204)
  @RequirePermissions('category.edit')
  removeImage(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.categories.removeImage(auth, id, meta);
  }
}
