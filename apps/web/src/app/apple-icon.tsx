import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

/** iOS home-screen icon rendered from the static app icon SVG. */
export default function AppleIcon() {
  const svg = readFileSync(join(process.cwd(), 'public/brand/cosmospos-app-icon.svg'));
  const src = `data:image/svg+xml;base64,${svg.toString('base64')}`;
  return new ImageResponse(<img src={src} width={180} height={180} alt="" />, size);
}
