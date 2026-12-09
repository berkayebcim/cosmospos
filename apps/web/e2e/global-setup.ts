import { execSync } from 'node:child_process';
import path from 'node:path';

/** Brings the test database up to date (same non-destructive steps as the API tests). */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL!;
  const options = {
    cwd: path.resolve(__dirname, '../../api'),
    env: { ...process.env, DATABASE_URL: url, DATABASE_MIGRATION_URL: url },
    stdio: 'ignore' as const,
  };
  execSync('npx prisma migrate deploy', options);
  execSync('npx prisma db seed', options);
}
