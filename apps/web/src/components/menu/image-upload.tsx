'use client';

import { ImageOff, ImagePlus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { MediaRef } from '@cosmospos/types';
import { api } from '../../lib/auth-client';
import { mediaSrc } from '../../lib/media';
import { errorMessage } from '../../lib/use-api';
import { Button } from '../ui/button';

const ACCEPT = 'image/jpeg,image/png,image/webp';
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Upload / replace / remove a menu image. The API re-encodes to WebP and strips
 * metadata; the checks here only save a round trip for obviously wrong files.
 */
export function ImageUpload({
  image,
  endpoint,
  disabled,
  onChange,
  alt,
}: {
  image: MediaRef | null;
  /** e.g. `/products/<id>/image` */
  endpoint: string;
  disabled?: boolean;
  onChange: (image: MediaRef | null) => void;
  alt: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const src = mediaSrc(image);

  async function upload(file: File) {
    setError(null);
    if (!ACCEPT.split(',').includes(file.type)) {
      setError('Yalnızca JPEG, PNG veya WebP görsel yükleyebilirsiniz.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('Görsel en fazla 5 MB olabilir.');
      return;
    }
    const form = new FormData();
    form.append('file', file);
    setBusy('upload');
    try {
      const res = await api<{ image: MediaRef | null }>(endpoint, { method: 'PUT', body: form });
      onChange(res.image);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
      if (input.current) input.current.value = '';
    }
  }

  async function remove() {
    setError(null);
    setBusy('remove');
    try {
      await api(endpoint, { method: 'DELETE' });
      onChange(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <div className="grid aspect-[4/3] w-full max-w-[220px] shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-surface-muted">
        {src ? (
          // Served by the API with immutable caching; next/image would need a remote pattern per deployment.
          <img src={src} alt={alt} className="size-full object-cover" loading="lazy" />
        ) : (
          <span className="flex flex-col items-center gap-1.5 text-xs text-muted">
            <ImageOff className="size-6" aria-hidden />
            Görsel yok
          </span>
        )}
      </div>
      <div className="space-y-2">
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<ImagePlus className="size-4" aria-hidden />}
            loading={busy === 'upload'}
            disabled={disabled || busy !== null}
            onClick={() => input.current?.click()}
          >
            {image ? 'Görseli değiştir' : 'Görsel yükle'}
          </Button>
          {image ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={<Trash2 className="size-4" aria-hidden />}
              loading={busy === 'remove'}
              disabled={disabled || busy !== null}
              onClick={() => void remove()}
            >
              Kaldır
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-muted">
          JPEG, PNG veya WebP · en fazla 5 MB · konum ve kamera bilgileri otomatik silinir.
        </p>
        {error ? (
          <p role="alert" className="text-xs font-medium text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
