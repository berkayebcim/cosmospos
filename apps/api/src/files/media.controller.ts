import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../auth/decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { STORAGE_KEY_PATTERN, StorageService } from './storage.service.js';

/**
 * Public menu images (shown on the QR menu without login). Only files marked
 * public are served; keys are random 128-bit values, so they cannot be listed
 * or guessed. Responses are immutable: a new upload gets a new key.
 */
@ApiExcludeController()
@Controller('media')
export class MediaController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  @Public()
  @Get(':scope/:owner/:name')
  async get(
    @Param('scope') scope: string,
    @Param('owner') owner: string,
    @Param('name') name: string,
    @Res() res: Response,
  ): Promise<void> {
    const key = `${scope}/${owner}/${name}`;
    if (!STORAGE_KEY_PATTERN.test(key)) throw new NotFoundException('Dosya bulunamadı.');
    const file = await this.prisma.withSystem((tx) =>
      tx.file.findFirst({ where: { storageKey: key, isPublic: true }, select: { mimeType: true } }),
    );
    if (!file) throw new NotFoundException('Dosya bulunamadı.');
    const data = await this.storage.get(key);
    res.set({
      'Content-Type': file.mimeType,
      'Content-Length': String(data.length),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'",
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  }
}
