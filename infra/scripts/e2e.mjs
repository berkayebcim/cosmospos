#!/usr/bin/env node
/**
 * Acceptance tests: builds the API and web against the E2E ports, then runs Playwright.
 *   npm run test:e2e            build + run
 *   npm run test:e2e -- --no-build [playwright args]
 * The web bundle then points at localhost:4100; run `npm run build` again before `npm start`.
 */
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2).filter((a) => a !== '--no-build');
const run = (command, env = {}, cwd = '.') => {
  const r = spawnSync(command, {
    shell: true,
    stdio: 'inherit',
    cwd,
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
if (!process.argv.includes('--no-build')) {
  run('npm run build', { NEXT_PUBLIC_API_URL: 'http://localhost:4100/api/v1' });
}
run(`npx playwright test ${args.join(' ')}`, {}, 'apps/web');
