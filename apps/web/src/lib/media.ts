import type { MediaRef } from '@cosmospos/types';
import { apiBaseUrl } from './api';

/** Absolute URL of a public menu image served by the API. */
export function mediaSrc(media: MediaRef | null | undefined): string | null {
  if (!media) return null;
  const base = apiBaseUrl();
  return base ? `${base}${media.url}` : null;
}
