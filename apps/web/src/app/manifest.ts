import type { MetadataRoute } from 'next';
import { BRAND } from '@orbitora/shared';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND.productName} — ${BRAND.category}`,
    short_name: BRAND.productName,
    description: BRAND.sloganTr,
    start_url: '/app',
    display: 'standalone',
    background_color: '#F5F7F8',
    theme_color: '#172B3A',
    lang: 'tr',
    icons: [
      { src: '/brand/orbitora-app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  };
}
