/**
 * Load test: one busy branch on the built API (`dist`) and the *_test database.
 *   npm run test:load -w @cosmospos/api            (defaults: 30 s, 100 guests)
 *   LOAD_SECONDS=60 LOAD_GUESTS=150 npm run test:load -w @cosmospos/api
 * Guests browse the menu and order; kitchen, waiters and till poll like the real screens.
 */
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { createPrismaClient } from '../src/prisma/create-prisma-client.js';
import { createTenant, freshIp, PASSWORD } from '../test/fixtures.js';

loadEnv({ path: path.resolve(__dirname, '../../../.env'), quiet: true });
const { TEST_DATABASE_URL, TEST_APP_DATABASE_URL } = process.env;
for (const url of [TEST_DATABASE_URL, TEST_APP_DATABASE_URL]) {
  if (!url || !/_test(\?|$)/.test(url)) throw new Error('Load test needs the *_test databases.');
}
const SECONDS = Number(process.env.LOAD_SECONDS ?? 30);
const GUESTS = Number(process.env.LOAD_GUESTS ?? 100);
const TABLES = 30;
const PORT = 4200;
const IP = freshIp();
const BASE = `http://localhost:${PORT}/api/v1`;
const LIMITS: Record<string, number> = { default: 500, 'sipariş gönder': 1000 };

const samples = new Map<string, number[]>();
const errors = new Map<string, number>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function hit<T>(name: string, method: string, url: string, token?: string, body?: unknown) {
  const started = performance.now();
  let status: number | string = 'network';
  try {
    const res = await fetch(BASE + url, {
      method,
      headers: {
        'content-type': 'application/json',
        // Everyone is on the restaurant's Wi-Fi: one address.
        'x-forwarded-for': IP,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    status = res.status;
    const json = (await res.json()) as T;
    if (res.ok) {
      const list = samples.get(name) ?? [];
      list.push(performance.now() - started);
      samples.set(name, list);
      return json;
    }
  } catch {
    // Counted below.
  }
  const key = `${name} → ${status}`;
  errors.set(key, (errors.get(key) ?? 0) + 1);
  return null;
}

async function main(): Promise<void> {
  const db = createPrismaClient({ connectionString: TEST_DATABASE_URL! });
  const t = await createTenant(db, {
    plan: 'enterprise',
    branches: 1,
    users: {
      owner: { role: 'owner' },
      kitchen: { role: 'kitchen_staff', branch: 0 },
      waiter: { role: 'waiter', branch: 0 },
      cashier: { role: 'cashier', branch: 0 },
    },
  });
  const branch = t.branches[0]!.id;
  const products: string[] = [];
  for (let c = 0; c < 8; c++) {
    const cat = await db.category.create({ data: { tenantId: t.tenantId, name: `Kategori ${c}` } });
    for (let p = 0; p < 10; p++) {
      const row = await db.product.create({
        data: {
          tenantId: t.tenantId,
          categoryId: cat.id,
          name: `Ürün ${c}-${p}`,
          slug: `urun-${c}-${p}`,
          basePriceMinor: 10_000 + p * 500,
          taxRateBps: 1000,
          stationType: c % 2 ? 'hot' : 'beverage',
        },
      });
      products.push(row.id);
    }
  }
  await db.$disconnect();

  const api = spawn(process.execPath, ['dist/main.js'], {
    cwd: path.resolve(__dirname, '..'),
    stdio: ['ignore', 'ignore', 'inherit'],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      API_PORT: String(PORT),
      DATABASE_URL: TEST_APP_DATABASE_URL,
      // The real limits stay on.
      TRUST_PROXY: 'true',
      REDIS_URL: '',
      LOG_LEVEL: 'error',
    },
  });
  try {
    for (let i = 0; ; i++) {
      const up = await fetch(`${BASE}/health`).catch(() => null);
      if (up?.ok) break;
      if (i > 60) throw new Error('API did not start (run `npm run build` first).');
      await sleep(500);
    }
    const token: Record<string, string> = {};
    for (const [k, u] of Object.entries(t.users)) {
      const r = await hit<{ accessToken: string }>('giriş', 'POST', '/auth/login', undefined, {
        email: u.email,
        password: PASSWORD,
      });
      token[k] = r!.accessToken;
    }
    const qr: string[] = [];
    for (let n = 1; n <= TABLES; n++) {
      const r = await hit<{ qr: { url: string } }>(
        'kurulum',
        'POST',
        `/branches/${branch}/tables`,
        token.owner,
        { number: n, capacity: 4, areaId: null, posX: 0, posY: 0, width: 2, height: 2 },
      );
      if (!r) throw new Error(`Table setup failed: ${JSON.stringify([...errors])}`);
      qr.push(r.qr.url.split('/').pop()!);
    }
    samples.clear();

    const until = Date.now() + SECONDS * 1000;
    const loop = async (fn: () => Promise<unknown>, pauseMs: number) => {
      await sleep(Math.random() * pauseMs);
      while (Date.now() < until) {
        await fn();
        await sleep(pauseMs * (0.5 + Math.random()));
      }
    };
    const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)]!;
    const guest = async () => {
      const tok = pick(qr);
      const guestKey = randomBytes(15).toString('base64url');
      await hit('QR menü', 'GET', `/public/qr/${tok}/menu`);
      await sleep(500 + Math.random() * 1500);
      // One visit in six orders; the rest only browse.
      if (Math.random() > 1 / 6) return;
      await hit('sipariş gönder', 'POST', `/public/qr/${tok}/orders`, undefined, {
        idempotencyKey: randomUUID(),
        guestKey,
        note: null,
        items: [1, 2, 3].map(() => ({ productId: pick(products), quantity: 1 })),
      });
      await hit('sipariş takibi', 'GET', `/public/qr/${tok}/orders?guestKey=${guestKey}`);
    };
    const kitchen = async () => {
      const b = await hit<{ pending: { orderId: string }[]; tickets: { id: string }[] }>(
        'mutfak ekranı',
        'GET',
        `/branches/${branch}/kitchen`,
        token.kitchen,
      );
      const p = b?.pending[0];
      if (p)
        await hit('sipariş onayı', 'POST', `/orders/${p.orderId}/actions`, token.kitchen, {
          action: 'accept',
        });
      const k = b?.tickets[0];
      if (k) await hit('hazır', 'POST', `/kitchen/tickets/${k.id}/ready`, token.kitchen, {});
    };
    await Promise.all([
      ...Array.from({ length: GUESTS }, () => loop(guest, 3000)),
      ...Array.from({ length: 2 }, () => loop(kitchen, 1000)),
      ...Array.from({ length: 5 }, () =>
        loop(() => hit('garson ekranı', 'GET', `/branches/${branch}/service`, token.waiter), 5000),
      ),
      ...Array.from({ length: 2 }, () =>
        loop(
          () => hit('kasa listesi', 'GET', `/branches/${branch}/checks?status=open`, token.cashier),
          5000,
        ),
      ),
    ]);

    let failed = 0;
    let total = 0;
    console.log(`\n${GUESTS} misafir, ${TABLES} masa, ${SECONDS} sn\n`);
    console.log('istek             adet   p50    p95    p99 (ms)');
    for (const [name, list] of [...samples].sort()) {
      list.sort((a, b) => a - b);
      const q = (f: number) =>
        Math.round(list[Math.min(list.length - 1, Math.floor(list.length * f))]!);
      total += list.length;
      const over = q(0.95) > (LIMITS[name] ?? LIMITS.default!);
      if (over) failed++;
      console.log(
        `${name.padEnd(16)} ${String(list.length).padStart(5)} ${String(q(0.5)).padStart(6)} ${String(q(0.95)).padStart(6)} ${String(q(0.99)).padStart(6)}${over ? '  ✗ sınır aşıldı' : ''}`,
      );
    }
    console.log(`\nhata: ${[...errors].map(([k, v]) => `${k}: ${v}`).join(', ') || 'yok'}`);
    // Two kitchen screens may grab the same ticket: 409 is the correct answer, not a failure.
    const real = [...errors].filter(([k]) => !k.endsWith('409')).reduce((n, [, v]) => n + v, 0);
    console.log(
      `toplam ${total} istek, ${(total / SECONDS).toFixed(1)} istek/sn, hata oranı %${((real / (total + real)) * 100).toFixed(2)}`,
    );
    if (failed || real / (total + real) > 0.01) process.exitCode = 1;
  } finally {
    api.kill();
  }
}
void main();
