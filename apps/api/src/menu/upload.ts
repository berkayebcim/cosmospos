import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';
import { MAX_IMAGE_BYTES } from '../files/image.js';

/** Subset of multer's file object that we rely on. */
export interface UploadedImage {
  buffer: Buffer;
  originalname: string;
  size: number;
}

/** Single in-memory `file` field, 5 MB; content is verified by `processImage`. */
export const ImageUpload = () =>
  applyDecorators(
    UseInterceptors(
      FileInterceptor('file', {
        limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0, parts: 2 },
      }),
    ),
    ApiConsumes('multipart/form-data'),
    ApiBody({
      schema: {
        type: 'object',
        properties: { file: { type: 'string', format: 'binary' } },
        required: ['file'],
      },
    }),
  );
