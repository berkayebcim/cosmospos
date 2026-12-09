import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { API, WEB } from '../playwright.config';

/**
 * The 20 acceptance flows of the product brief, in one restaurant's day.
 * Flow 17 (online payment) waits for a payment provider: the test asserts that the
 * product does not pretend to offer it.
 */
test.describe.configure({ mode: 'serial' });

const run = randomBytes(4).toString('hex');
/** Fresh per run; these accounts exist only in the test database. */
const PASSWORD = `E2e-${randomBytes(12).toString('base64url')}`;
const owner = `sahip-${run}@test.cosmospos.local`;
const restaurant = `Kabul Lokantası ${run}`;
const slug = `kabul-${run}`;

let admin: Page;
let ownerPage: Page;
let guest: Page;
let kitchen: Page;
let waiter: Page;
let cashier: Page;
let ownerToken = '';
let branchId = '';
let qrUrl = '';

/** A screen with its own session that fails the test on script errors or CSP violations. */
const problems: string[] = [];
async function newScreen(browser: Browser, viewport?: { width: number; height: number }) {
  const context = await browser.newContext({ baseURL: WEB, ...(viewport ? { viewport } : {}) });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${page.url()}: ${e.message}`));
  page.on('console', (m) => {
    if (/Content Security Policy|Hydration/i.test(m.text())) problems.push(m.text());
  });
  return page;
}

function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret.replace(/[\s=]/g, '')]
    .map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0'))
    .join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const at = h[19]! & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Giriş yap' }).click();
}

async function call<T>(
  method: string,
  url: string,
  body?: unknown,
  token = ownerToken,
): Promise<T> {
  const res = await fetch(`${API}${url}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

async function apiLogin(email: string): Promise<string> {
  const res = await call<{ accessToken: string }>(
    'POST',
    '/auth/login',
    { email, password: PASSWORD },
    '',
  );
  return res.accessToken;
}

/** Opens the till on a table's check. */
async function openCheck(page: Page, table: string) {
  await page.goto('/app/pos');
  await page
    .getByRole('button', { name: new RegExp(`${table} `) })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: new RegExp(`^${table} `) })).toBeVisible();
}

test.afterEach(() => {
  expect(problems.splice(0), 'script errors or policy violations').toEqual([]);
});

test('1. Restoran oluşturulması', async ({ browser }) => {
  const email = execFileSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/e2e-platform-admin.ts'],
    {
      cwd: path.resolve(__dirname, '../../api'),
      env: { ...process.env, E2E_PASSWORD: PASSWORD },
      encoding: 'utf8',
    },
  ).trim();
  admin = await newScreen(browser);
  await signIn(admin, email);
  // Platform accounts must set up two-step verification first.
  await admin.getByRole('button', { name: /anahtar/i }).click();
  const secret = await admin.locator('p.font-mono').innerText();
  await admin.getByRole('textbox').first().fill(totp(secret));
  await admin.getByRole('checkbox').check();
  await admin.getByRole('button', { name: 'Devam et' }).click();

  await admin.goto('/admin/tenants');
  await admin
    .getByRole('button', { name: /restoran/i })
    .first()
    .click();
  const form = admin.getByRole('dialog');
  await form.getByLabel('İşletme adı').fill(restaurant);
  await form.getByLabel('Kısa ad', { exact: false }).first().fill(slug);
  await form.getByLabel('Paket').selectOption('pro');
  await form.getByLabel('Ad soyad').fill('Kabul Sahibi');
  await form.getByLabel('E-posta').fill(owner);
  await form.getByRole('button', { name: 'Oluştur' }).click();
  await expect(form.getByText('Restoran oluşturuldu')).toBeVisible();
  const text =
    (await form.innerText()) +
    (await form
      .locator('input')
      .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value).join(' ')));
  const invite = /https?:\/\/\S+#token=[\w-]+/.exec(text)?.[0];
  expect(invite).toBeTruthy();

  // The owner opens the one-time link and chooses a password.
  ownerPage = await newScreen(browser);
  await ownerPage.goto(invite!);
  await ownerPage.getByLabel('Yeni şifre', { exact: true }).fill(PASSWORD);
  await ownerPage.getByLabel('Yeni şifre (tekrar)').fill(PASSWORD);
  await ownerPage.locator('form button[type=submit]').click();
  await expect(ownerPage.getByText('Hesabınız hazır')).toBeVisible();
  await signIn(ownerPage, owner);
  await expect(ownerPage).toHaveURL(/\/app/);
  ownerToken = await apiLogin(owner);
});

test('2. Şube oluşturulması', async () => {
  await ownerPage.goto('/app/branches');
  await ownerPage
    .getByRole('button', { name: /şube (ekle|oluştur)|yeni şube/i })
    .first()
    .click();
  const d = ownerPage.getByRole('dialog');
  await d.getByLabel('Şube adı').fill('Sahil');
  await d
    .getByRole('button', { name: /kaydet|oluştur|ekle/i })
    .last()
    .click();
  await expect(d).toBeHidden();
  await expect(ownerPage.getByRole('main').getByText('Sahil').first()).toBeVisible();
  const branches = await call<{ id: string; name: string }[]>('GET', '/branches');
  branchId = branches.find((b) => b.name === 'Merkez')!.id;
});

test('3. Masa oluşturulması', async () => {
  await ownerPage.goto('/app/tables');
  const branch = ownerPage.getByLabel('Şube', { exact: true }).last();
  await branch.selectOption(branchId);
  await ownerPage.getByRole('button', { name: 'Masa ekle' }).first().click();
  const d = ownerPage.getByRole('dialog');
  await d.getByLabel('Masa numarası').fill('1');
  await d.getByLabel('Kişi sayısı').fill('4');
  await d
    .getByRole('button', { name: /kaydet|oluştur|ekle/i })
    .last()
    .click();
  await expect(ownerPage.getByRole('button', { name: /^Masa 1, .*4 kişilik/ })).toBeVisible();
});

test('4. QR kod oluşturulması', async () => {
  await ownerPage.goto('/app/qr');
  await ownerPage.getByLabel('Şube', { exact: true }).last().selectOption(branchId);
  const link = ownerPage.getByRole('link', { name: 'Masa 1 menüsünü yeni sekmede aç' });
  await expect(link).toBeVisible();
  qrUrl = (await link.getAttribute('href'))!;
  expect(qrUrl).toMatch(/\/q\/[\w-]{20,}$/);
  const [download] = await Promise.all([
    ownerPage.waitForEvent('download'),
    ownerPage.getByRole('button', { name: 'Masa 1 QR PNG indir' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);
});

test('hazırlık: menü ve personel', async ({ browser }) => {
  const cat = await call<{ id: string }>('POST', '/categories', { name: 'Ana Yemek' });
  await call('POST', '/products', {
    categoryId: cat.id,
    name: 'Köfte',
    slug: 'kofte',
    basePriceMinor: 30000,
    taxRateBps: 1000,
    stationType: 'hot',
    allergens: [{ code: 'gluten', presence: 'contains' }],
  });
  const roles = await call<{ id: string; key: string }[]>('GET', '/roles');
  const staff: Record<string, string> = {};
  for (const key of ['kitchen_staff', 'waiter', 'cashier']) {
    const email = `${key}-${run}@test.cosmospos.local`;
    const { invitation } = await call<{ invitation: { url: string } }>(
      'POST',
      '/users/invitations',
      {
        email,
        fullName: `Test ${key}`,
        assignments: [{ roleId: roles.find((r) => r.key === key)!.id, branchId }],
      },
    );
    const token = new URLSearchParams(new URL(invitation.url).hash.slice(1)).get('token');
    await call('POST', '/auth/invitations/accept', { token, password: PASSWORD }, '');
    staff[key] = email;
  }
  kitchen = await newScreen(browser);
  await signIn(kitchen, staff.kitchen_staff!);
  waiter = await newScreen(browser, { width: 390, height: 844 });
  await signIn(waiter, staff.waiter!);
  cashier = await newScreen(browser);
  await signIn(cashier, staff.cashier!);
  for (const p of [kitchen, waiter, cashier]) await expect(p).toHaveURL(/\/app/);
});

test('5. QR menüye erişim', async ({ browser }) => {
  guest = await newScreen(browser, { width: 390, height: 844 });
  await guest.goto(qrUrl);
  await expect(guest.getByRole('heading', { name: restaurant })).toBeVisible();
  await expect(guest.getByText('Masa 1').first()).toBeVisible();
  expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('6. Ürün seçimi', async () => {
  await guest.getByRole('button', { name: /Köfte/ }).first().click();
  await expect(guest.getByRole('dialog').getByRole('heading', { name: 'Köfte' })).toBeVisible();
  await expect(guest.getByText(/gluten/i).first()).toBeVisible();
});

test('7. Sepet', async () => {
  await guest.getByRole('button', { name: /Sepete ekle/ }).click();
  await guest.getByRole('button', { name: /Sepeti gör/ }).click();
  await expect(guest.getByRole('dialog')).toContainText('Köfte');
  await expect(guest.getByText('₺300,00').first()).toBeVisible();
});

test('8. Sipariş oluşturma', async () => {
  await guest.getByRole('button', { name: /Siparişi gönder/ }).click();
  await expect(guest.getByRole('heading', { name: 'Siparişlerim' })).toBeVisible();
  await expect(guest.getByRole('dialog')).toContainText('Köfte');
});

test('9. Mutfak sipariş kabulü', async () => {
  await kitchen.goto('/app/kitchen');
  await kitchen.getByRole('button', { name: 'Onayla' }).click();
  await expect(kitchen.getByRole('article')).toContainText('Köfte');
});

test('10. Hazırlık', async () => {
  await kitchen.getByRole('article').getByRole('button', { name: 'Başla' }).click();
  await expect(kitchen.getByRole('article')).toContainText('Hazırlanıyor');
});

test('11. Hazır durumu', async () => {
  await kitchen.getByRole('article').getByRole('button', { name: 'Hazır', exact: true }).click();
  await expect(
    kitchen.getByRole('article').getByRole('button', { name: 'Hazır', exact: true }),
  ).toBeHidden();
});

test('12. Garson teslim alması', async () => {
  await waiter.goto('/app/waiters');
  await waiter.getByRole('tab', { name: /Hazır ürünler/ }).click();
  await waiter.getByRole('button', { name: 'Teslim al' }).click();
  await expect(waiter.getByText('Teslim alındı', { exact: true })).toBeVisible();
});

test('13. Masaya servis', async () => {
  await waiter.getByRole('button', { name: 'Servis et', exact: true }).click();
  await expect(waiter.getByText('Servis bekleyen ürün yok')).toBeVisible();
});

test('14. Kasa adisyonu', async () => {
  await openCheck(cashier, 'Masa 1');
  await expect(cashier.getByText('Köfte').first()).toBeVisible();
  await expect(cashier.getByText('₺300,00').first()).toBeVisible();
});

test('15. Nakit tahsilat ve 18. Hesap bölme', async () => {
  // Two people: the first half in cash.
  await cashier.getByRole('button', { name: 'Kişi artır' }).click();
  await expect(cashier.getByLabel('Tutar')).toHaveValue(/^150/);
  await cashier.getByLabel('Alınan nakit').fill('200');
  await expect(cashier.getByText('Para üstü: ₺50,00')).toBeVisible();
  await cashier.getByRole('button', { name: '₺150,00 tahsil et' }).click();
  await expect(cashier.getByText('Kısmen ödendi').first()).toBeVisible();
});

test('16. Kart tahsilat kaydı', async () => {
  await cashier.getByRole('radio', { name: /kart/i }).click();
  await cashier.getByLabel('Slip / provizyon no').fill('123456');
  await cashier.getByRole('button', { name: '₺150,00 tahsil et' }).click();
  await expect(cashier.getByText('Adisyon kapandı')).toBeVisible();
});

test('17. Online ödeme: sağlayıcı seçilmeden sunulmaz', async () => {
  await guest.goto(qrUrl);
  await expect(guest.getByRole('heading', { name: restaurant })).toBeVisible();
  await expect(guest.getByText(/online öde|kartla öde/i)).toHaveCount(0);
});

test('19. İade', async () => {
  // The cashier may not refund; the owner may.
  await expect(cashier.getByRole('button', { name: 'İade' })).toHaveCount(0);
  await ownerPage.goto('/app/pos');
  await ownerPage.getByLabel('Şube', { exact: true }).last().selectOption(branchId);
  await ownerPage.getByText('Ödenenler').click();
  await ownerPage
    .getByRole('button', { name: /Masa 1 / })
    .first()
    .click();
  await ownerPage.getByRole('button', { name: 'İade' }).first().click();
  const d = ownerPage.getByRole('dialog');
  await d.getByLabel('Tutar').fill('50');
  await d.getByLabel('Gerekçe').fill('Kabul testi');
  await d.getByRole('button', { name: 'İadeyi kaydet' }).click();
  await expect(ownerPage.getByText(/İade ₺50,00 · Kabul testi/).first()).toBeVisible();
});

test('20. Raporlama', async () => {
  await ownerPage.goto('/app/reports');
  await expect(ownerPage.getByRole('cell', { name: 'Köfte' })).toBeVisible();
  await expect(ownerPage.getByRole('heading', { name: 'Personel performansı' })).toBeVisible();
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(
    new Date(),
  );
  const report = await call<{ income: object }>(
    'GET',
    `/reports/financial?from=${today}&to=${today}&branchId=${branchId}`,
  );
  // Takings 300, refund 50 (kuruş).
  expect(report.income).toMatchObject({ grossMinor: 30000, refundMinor: 5000, netMinor: 25000 });
});

test('ek: garson siparişi mutfağa düşer', async () => {
  await waiter.goto('/app/waiters');
  await waiter.getByRole('button', { name: /^Masa 1/ }).click();
  await waiter.getByRole('button', { name: 'Sipariş al' }).click();
  await waiter.getByRole('button', { name: 'Köfte ekle' }).click();
  await waiter.getByRole('button', { name: /Siparişi gözden geçir/ }).click();
  await waiter.getByRole('button', { name: /Siparişi gönder/ }).click();
  await kitchen.goto('/app/kitchen');
  await expect(kitchen.getByRole('article').filter({ hasText: 'Masa 1' })).toContainText('Köfte');
});

test('ek: kasada masasız hızlı satış', async () => {
  await cashier.goto('/app/pos');
  await cashier.getByRole('button', { name: 'Hızlı satış' }).click();
  await cashier.getByRole('button', { name: 'Köfte ekle' }).click();
  await cashier.getByRole('button', { name: /Siparişi gözden geçir/ }).click();
  await cashier.getByRole('button', { name: /Siparişi gönder/ }).click();
  await cashier.getByRole('button', { name: '₺300,00 tahsil et' }).click();
  await expect(cashier.getByText(/^(Ödendi|Adisyon kapandı)$/).first()).toBeVisible();
});

test('ek: salon ekranı yalnız sipariş numarası gösterir', async ({ browser }) => {
  const screen = await call<{ token?: string; url?: string }>(
    'POST',
    `/branches/${branchId}/displays`,
    { name: 'Salon', mode: 'order_status', isActive: true, slideSeconds: 10, categoryIds: [] },
  );
  const token = screen.token ?? screen.url!.split('/').pop();
  const tv = await newScreen(browser, { width: 1920, height: 1080 });
  await tv.goto(`/ekran/${token}`);
  await expect(tv.getByText('Hazırlanıyor').first()).toBeVisible();
  await expect(tv.getByText('Köfte')).toHaveCount(0);
});

test('ek: garson mali raporu göremez', async () => {
  await waiter.goto('/app/reports');
  await expect(waiter.getByText('Bu sayfayı görüntüleme yetkiniz yok')).toBeVisible();
});

test('ek: kampanya QR menü fiyatına yansır', async () => {
  const products = await call<{ items: { id: string }[] }>('GET', '/products');
  await call('POST', '/campaigns', {
    name: 'Yarı fiyat',
    kind: 'percent',
    percent: 50,
    branchId: null,
    productIds: [products.items[0]!.id],
    categoryIds: [],
    daysOfWeek: [],
    startTime: null,
    endTime: null,
    startsOn: null,
    endsOn: null,
    isActive: true,
  });
  await guest.goto(qrUrl);
  await expect(guest.getByText('₺150,00').first()).toBeVisible();
});

test('ek: müşteri kartı ekranları, kampanya ve stok ekranları hatasız açılır', async () => {
  for (const path of [
    '/app',
    '/app/orders',
    '/app/customers',
    '/app/campaigns',
    '/app/displays',
    '/app/stock',
    '/app/recipes',
    '/app/expenses',
    '/app/payments',
    '/app/day-end',
    '/app/staff',
    '/app/shifts',
    '/app/subscription',
    '/app/settings',
    '/app/delivery',
    '/app/products',
    '/app/menu',
    '/app/categories',
  ]) {
    await ownerPage.goto(path);
    await expect(ownerPage.getByRole('heading', { level: 1 }), path).toBeVisible();
  }
});

test('ek: beyaz ve koyu tema arasında geçiş kalıcıdır', async () => {
  await ownerPage.goto('/app');
  const background = () =>
    ownerPage.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await ownerPage.getByRole('button', { name: 'Koyu temaya geç' }).click();
  expect(await background()).toBe('rgb(7, 7, 9)');
  await ownerPage.reload();
  expect(await background()).toBe('rgb(7, 7, 9)');
  await ownerPage.getByRole('button', { name: 'Beyaz temaya geç' }).click();
  expect(await background()).toBe('rgb(250, 250, 250)');
});
