import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_INPUT_PIXELS = 40_000_000;
const MAX_EDGE = 1600;

/** Magic-byte check: the client's file name and Content-Type are never trusted. */
export function sniffImageType(buf: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'png';
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'webp';
  return null;
}

export interface ProcessedImage {
  data: Buffer;
  width: number;
  height: number;
  sha256: string;
}

/**
 * Decodes and re-encodes an uploaded photo: orientation applied, at most
 * 1600 px on the long edge, WebP, and every metadata block (EXIF/GPS, XMP,
 * ICC) dropped. Anything that is not a real JPEG/PNG/WebP is refused.
 */
export async function processImage(buf: Buffer): Promise<ProcessedImage> {
  if (buf.length === 0) throw new BadRequestException('Dosya boş.');
  if (buf.length > MAX_IMAGE_BYTES) throw new BadRequestException('Görsel en fazla 5 MB olabilir.');
  const type = sniffImageType(buf);
  if (!type) throw new BadRequestException('Yalnızca JPEG, PNG veya WebP görsel yüklenebilir.');
  try {
    const input = sharp(buf, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });
    const meta = await input.metadata();
    if (meta.format !== type) {
      throw new Error('format mismatch');
    }
    if ((meta.width ?? 0) < 64 || (meta.height ?? 0) < 64) {
      throw new BadRequestException('Görsel en az 64×64 piksel olmalı.');
    }
    const { data, info } = await input
      .rotate()
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return {
      data,
      width: info.width,
      height: info.height,
      sha256: createHash('sha256').update(data).digest('hex'),
    };
  } catch (err) {
    if (err instanceof BadRequestException) throw err;
    throw new BadRequestException('Görsel okunamadı; dosya bozuk ya da desteklenmiyor.');
  }
}
