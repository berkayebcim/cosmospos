#!/usr/bin/env node
// Writes the static CosmosPos logo files to apps/web/public/brand and the
// favicon to apps/web/src/app/icon.svg. Geometry mirrors MARK_PATHS in
// apps/web/src/components/brand/logo.tsx. Run: npm run brand:assets
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const INK = '#07070A';
const ORANGE = '#FF7800';
const WHITE = '#FFFFFF';
const out = resolve(import.meta.dirname, '../../apps/web/public/brand');
mkdirSync(out, { recursive: true });

const mark = (ring, x = 0, y = 0, scale = 1) => `
  <defs><linearGradient id="o" gradientUnits="userSpaceOnUse" x1="-21" y1="0" x2="21" y2="0"><stop offset="0" stop-color="#5B54FF"/><stop offset="0.5" stop-color="#8F5BFF"/><stop offset="1" stop-color="${ORANGE}"/></linearGradient></defs>
  <g transform="translate(${x} ${y}) scale(${scale})">
    <g transform="translate(24 24) rotate(-28)" fill="none" stroke="url(#o)" stroke-linecap="round">
      <path d="M -21 0 A 21 7.5 0 0 1 21 0" stroke-width="2.25" stroke-opacity="0.55"/>
    </g>
    <path d="M 33.3 14.7 A 13 13 0 1 0 33.3 33.3" fill="none" stroke="${ring}" stroke-width="5" stroke-linecap="round"/>
    <g transform="translate(24 24) rotate(-28)" fill="none" stroke="url(#o)" stroke-linecap="round">
      <path d="M -21 0 A 21 7.5 0 0 0 21 0" stroke-width="2.25"/>
      <circle cx="20" cy="0" r="3.6" fill="${ORANGE}" stroke="none"/>
    </g>
  </g>`;

const word = (fill, x, y, size, anchor = 'start') =>
  `<text x="${x}" y="${y}" fill="${fill}" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-weight="600" font-size="${size}" letter-spacing="${-size * 0.02}" text-anchor="${anchor}">Cosmos<tspan fill="${fill === WHITE ? ORANGE : '#A84600'}">Pos</tspan></text>`;

const svg = (w, h, body, bg) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="CosmosPos">${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ''}${body}\n</svg>\n`;

const files = {
  'cosmospos-mark-on-light.svg': svg(48, 48, mark(INK)),
  'cosmospos-mark-on-dark.svg': svg(48, 48, mark(WHITE)),
  'cosmospos-horizontal-on-light.svg': svg(200, 56, mark(INK, 4, 4) + word(INK, 64, 36, 25)),
  'cosmospos-horizontal-on-dark.svg': svg(200, 56, mark(WHITE, 4, 4) + word(WHITE, 64, 36, 25)),
  'cosmospos-vertical-on-light.svg': svg(
    200,
    128,
    mark(INK, 64, 4, 1.5) + word(INK, 100, 118, 26, 'middle'),
  ),
  'cosmospos-vertical-on-dark.svg': svg(
    200,
    128,
    mark(WHITE, 64, 4, 1.5) + word(WHITE, 100, 118, 26, 'middle'),
  ),
  // App icon: white mark on a near-black rounded square.
  'cosmospos-app-icon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="CosmosPos"><rect width="512" height="512" rx="112" fill="${INK}"/>${mark(WHITE, 64, 64, 8)}\n</svg>\n`,
};
for (const [name, content] of Object.entries(files)) writeFileSync(resolve(out, name), content);

// Favicon: mark on a near-black rounded square stays legible at 16 px on any tab colour.
writeFileSync(
  resolve(import.meta.dirname, '../../apps/web/src/app/icon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${INK}"/>${mark(WHITE, 4, 4, 1.1667)}\n</svg>\n`,
);
console.log(`Wrote ${Object.keys(files).length} brand files + favicon.`);
