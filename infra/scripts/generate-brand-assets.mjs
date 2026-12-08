#!/usr/bin/env node
// Writes the static ORBITORA logo files to apps/web/public/brand and the
// favicon to apps/web/src/app/icon.svg. Geometry mirrors MARK_PATHS in
// apps/web/src/components/brand/logo.tsx. Run: npm run brand:assets
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const NAVY = '#172B3A';
const EMERALD = '#0F9D83';
const WHITE = '#FFFFFF';
const out = resolve(import.meta.dirname, '../../apps/web/public/brand');
mkdirSync(out, { recursive: true });

const mark = (ring, x = 0, y = 0, scale = 1) => `
  <g transform="translate(${x} ${y}) scale(${scale})">
    <g transform="translate(24 24) rotate(-28)" fill="none" stroke="${EMERALD}" stroke-linecap="round">
      <path d="M -21 0 A 21 7.5 0 0 1 21 0" stroke-width="2.25" stroke-opacity="0.45"/>
    </g>
    <circle cx="24" cy="24" r="12.5" fill="none" stroke="${ring}" stroke-width="5"/>
    <g transform="translate(24 24) rotate(-28)" fill="none" stroke="${EMERALD}" stroke-linecap="round">
      <path d="M -21 0 A 21 7.5 0 0 0 21 0" stroke-width="2.25"/>
      <circle cx="15.6" cy="5" r="3.4" fill="${EMERALD}" stroke="none"/>
    </g>
  </g>`;

const word = (fill, x, y, size, anchor = 'start') =>
  `<text x="${x}" y="${y}" fill="${fill}" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-weight="600" font-size="${size}" letter-spacing="${size * 0.2}" text-anchor="${anchor}">ORBITORA</text>`;

const svg = (w, h, body, bg) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="ORBITORA">${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ''}${body}\n</svg>\n`;

const files = {
  'orbitora-mark-on-light.svg': svg(48, 48, mark(NAVY)),
  'orbitora-mark-on-dark.svg': svg(48, 48, mark(WHITE)),
  'orbitora-horizontal-on-light.svg': svg(260, 56, mark(NAVY, 4, 4) + word(NAVY, 64, 37, 22)),
  'orbitora-horizontal-on-dark.svg': svg(260, 56, mark(WHITE, 4, 4) + word(WHITE, 64, 37, 22)),
  'orbitora-vertical-on-light.svg': svg(
    200,
    128,
    mark(NAVY, 64, 4, 1.5) + word(NAVY, 100, 116, 20, 'middle'),
  ),
  'orbitora-vertical-on-dark.svg': svg(
    200,
    128,
    mark(WHITE, 64, 4, 1.5) + word(WHITE, 100, 116, 20, 'middle'),
  ),
  // App icon: white mark on a Deep Navy rounded square.
  'orbitora-app-icon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="ORBITORA"><rect width="512" height="512" rx="112" fill="${NAVY}"/>${mark(WHITE, 64, 64, 8)}\n</svg>\n`,
};
for (const [name, content] of Object.entries(files)) writeFileSync(resolve(out, name), content);

// Favicon: mark on a navy rounded square stays legible at 16 px on any tab colour.
writeFileSync(
  resolve(import.meta.dirname, '../../apps/web/src/app/icon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${NAVY}"/>${mark(WHITE, 4, 4, 1.1667)}\n</svg>\n`,
);
console.log(`Wrote ${Object.keys(files).length} brand files + favicon.`);
