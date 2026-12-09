import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { processImage, sniffImageType } from './image.js';

async function jpegWithGps(): Promise<Buffer> {
  return sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#0F9D83' } })
    .jpeg()
    .withExif({ IFD0: { Artist: 'test', ImageDescription: 'gizli' } })
    .toBuffer();
}

describe('image processing', () => {
  it('sniffs real formats from magic bytes only', async () => {
    expect(sniffImageType(await jpegWithGps())).toBe('jpeg');
    expect(sniffImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffImageType(Buffer.from('GIF89a......'))).toBeNull();
  });

  it('resizes, converts to WebP and strips metadata', async () => {
    const out = await processImage(await jpegWithGps());
    expect(sniffImageType(out.data)).toBe('webp');
    expect(Math.max(out.width, out.height)).toBe(1600);
    const meta = await sharp(out.data).metadata();
    expect(meta.exif).toBeUndefined();
    expect(out.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects disguised, tiny and corrupt files', async () => {
    await expect(processImage(Buffer.from('<?php echo 1; ?>'))).rejects.toThrow(
      /JPEG, PNG veya WebP/,
    );
    const tiny = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } })
      .png()
      .toBuffer();
    await expect(processImage(tiny)).rejects.toThrow(/64×64/);
    const corrupt = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
    await expect(processImage(corrupt)).rejects.toThrow(/okunamadı/);
  });
});
