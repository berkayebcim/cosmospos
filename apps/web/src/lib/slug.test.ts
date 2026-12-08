import { describe, expect, it } from 'vitest';
import { slugify } from './slug';

describe('slugify', () => {
  it('transliterates Turkish letters and collapses separators', () => {
    expect(slugify('Kadıköy Şube')).toBe('kadikoy-sube');
    expect(slugify('  ÇAĞLAYAN & Güneşli  ')).toBe('caglayan-gunesli');
    expect(slugify('İstanbul')).toBe('istanbul');
  });
  it('stays within the 63 character limit without a trailing dash', () => {
    const s = slugify('a'.repeat(62) + ' b');
    expect(s.length).toBeLessThanOrEqual(63);
    expect(s.endsWith('-')).toBe(false);
  });
});
