'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import type { FieldValues, Path, Resolver, UseFormSetError } from 'react-hook-form';
import { z } from 'zod';
import { fieldErrors } from './use-api';

/** Empty strings from inputs become undefined before the shared schema validates. */
function blankToUndefined(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [
      k,
      typeof v === 'string' && v.trim() === '' ? undefined : v,
    ]),
  );
}

/** react-hook-form resolver for a shared @cosmospos/validation schema. */
export function formResolver<T extends FieldValues>(schema: z.ZodType): Resolver<T> {
  return zodResolver(z.preprocess(blankToUndefined, schema) as never) as unknown as Resolver<T>;
}

/** Maps a 400 response's field errors onto the form; returns true when any matched. */
export function applyServerErrors<T extends FieldValues>(
  err: unknown,
  setError: UseFormSetError<T>,
): boolean {
  const errors = fieldErrors(err);
  let matched = false;
  for (const [path, message] of Object.entries(errors)) {
    setError(path as Path<T>, { type: 'server', message });
    matched = true;
  }
  return matched;
}

/** Warns before leaving the page with unsaved changes. */
export function useUnsavedChangesWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
}

export const confirmDiscard = (dirty: boolean) =>
  !dirty || window.confirm('Kaydedilmemiş değişiklikler silinecek. Devam edilsin mi?');

/** "" for null/undefined so controlled inputs stay controlled. */
export const str = (v: string | null | undefined) => v ?? '';
