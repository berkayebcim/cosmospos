import type { MetadataRoute } from 'next';
import { BRAND } from '@cosmospos/shared';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND.productName} — ${BRAND.category}`,
    short_name: BRAND.productName,
    description: BRAND.sloganTr,
    start_url: '/app',
    display: 'standalone',
    background_color: '#070709',
    theme_color: '#070709',
    lang: 'tr',
    icons: [
      { src: '/brand/cosmospos-app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  };
}
