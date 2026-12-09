#!/usr/bin/env node
// Fails when a retired/temporary product name appears anywhere in tracked
// source or docs. CosmosPos is the only product name (see packages/shared/src/brand.ts).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Assembled at runtime so this file does not match itself.
const RETIRED = [
  ['OR', 'DORA'],
  ['ORBIT', 'ORA'],
  ['ORBIT', "['’]?S[ -]?CODE"],
].map((p) => p.join(''));
const pattern = new RegExp(RETIRED.join('|'), 'i');

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && !/\.(png|jpe?g|webp|ico|woff2?|lock)$/i.test(f) && f !== 'package-lock.json');

const hits = [];
for (const file of files) {
  if (pattern.test(file)) hits.push(`${file}: file name`);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  text.split('\n').forEach((line, i) => {
    if (pattern.test(line)) hits.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
}

if (hits.length) {
  console.error(`Retired brand name found (${hits.length}):\n${hits.join('\n')}`);
  process.exit(1);
}
console.log(`Brand check passed (${files.length} files).`);
