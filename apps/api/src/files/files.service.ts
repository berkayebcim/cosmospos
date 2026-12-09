import { randomBytes } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { MediaRef } from '@cosmospos/types';
import type { Tx } from '../prisma/prisma.service.js';
import { processImage } from './image.js';
import { StorageService } from './storage.service.js';

export interface StoredImage {
  key: string;
  sizeBytes: number;
  width: number;
  height: number;
  sha256: string;
}

export const mediaUrl = (key: string) => `/media/${key}`;

export function mediaRef(
  file: { id: string; storageKey: string; width: number | null; height: number | null } | null,
): MediaRef | null {
  return file
    ? { id: file.id, url: mediaUrl(file.storageKey), width: file.width, height: file.height }
    : null;
}

export const MEDIA_SELECT = { id: true, storageKey: true, width: true, height: true } as const;

/**
 * Upload pipeline: process → store object → (caller) write rows in a
 * transaction. If the transaction fails the object is removed again; an
 * object replaced by a newer one is removed after commit.
 */
@Injectable()
export class FilesService {
  private readonly log = new Logger(FilesService.name);

  constructor(private readonly storage: StorageService) {}

  async storeImage(tenantId: string, raw: Buffer): Promise<StoredImage> {
    const img = await processImage(raw);
    const key = `t/${tenantId.replace(/-/g, '')}/${randomBytes(16).toString('hex')}.webp`;
    await this.storage.put(key, img.data, 'image/webp');
    return {
      key,
      sizeBytes: img.data.length,
      width: img.width,
      height: img.height,
      sha256: img.sha256,
    };
  }

  createRow(
    tx: Tx,
    tenantId: string,
    stored: StoredImage,
    purpose: string,
    uploadedById: string,
    originalName: string | undefined,
  ) {
    return tx.file.create({
      data: {
        tenantId,
        bucket: this.storage.bucket,
        storageKey: stored.key,
        mimeType: 'image/webp',
        sizeBytes: stored.sizeBytes,
        sha256: stored.sha256,
        width: stored.width,
        height: stored.height,
        isPublic: true,
        purpose,
        uploadedById,
        originalName: originalName ? originalName.slice(0, 255) : null,
      },
      select: MEDIA_SELECT,
    });
  }

  /** Best effort; an orphaned object is harmless (unreferenced, random key). */
  async discard(key: string | null | undefined): Promise<void> {
    if (!key) return;
    try {
      await this.storage.delete(key);
    } catch (err) {
      this.log.warn(`Could not delete stored object ${key}: ${(err as Error).message}`);
    }
  }
}
