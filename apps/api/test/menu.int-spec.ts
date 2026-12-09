import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

describe('Phase 4 menu management (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  const storageDir = mkdtempSync(path.join(tmpdir(), 'cosmospos-media-'));
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);

  const ids: Record<string, string> = {};

  beforeAll(async () => {
    app = await createTestApp({ STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: storageDir });
    server = app.getHttpServer();
    a = await createTenant(db, {
      plan: 'pro',
      branches: 2,
      users: {
        owner: { role: 'owner' },
        bm: { role: 'branch_manager', branch: 0 },
        waiter: { role: 'waiter', branch: 0 },
      },
    });
    b = await createTenant(db, { plan: 'pro', branches: 1, users: { owner: { role: 'owner' } } });
    for (const [key, user] of Object.entries(a.users)) {
      t[`a.${key}`] = (await login(app, user.email)).accessToken;
    }
    t['b.owner'] = (await login(app, b.users.owner!.email)).accessToken;
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
    rmSync(storageDir, { recursive: true, force: true });
  });

  const product = (overrides: Record<string, unknown> = {}) => ({
    categoryId: ids.mains,
    name: 'Izgara Köfte',
    slug: 'izgara-kofte',
    description: 'Közde pişmiş köfte',
    basePriceMinor: 32000,
    taxRateBps: 1000,
    stationType: 'hot',
    weightGrams: 220,
    allergens: [{ code: 'gluten', presence: 'contains' }],
    ingredients: [
      { name: 'Dana kıyma', isRemovable: false },
      { name: 'Soğan', isRemovable: true },
    ],
    nutrition: { basis: 'per_serving', energyKcal: 540, proteinG: 34.5 },
    ...overrides,
  });

  describe('categories', () => {
    it('creates top-level and sub categories, enforcing two levels and unique names', async () => {
      const mains = await request(server)
        .post(`${API}/categories`)
        .set(as('a.owner'))
        .send({ name: 'Ana Yemekler' })
        .expect(201);
      ids.mains = mains.body.id;
      const drinks = await request(server)
        .post(`${API}/categories`)
        .set(as('a.owner'))
        .send({ name: 'İçecekler' })
        .expect(201);
      ids.drinks = drinks.body.id;
      expect(drinks.body.sortOrder).toBe(mains.body.sortOrder + 1);

      const sub = await request(server)
        .post(`${API}/categories`)
        .set(as('a.owner'))
        .send({ name: 'Sıcak İçecekler', parentId: ids.drinks })
        .expect(201);
      ids.hotDrinks = sub.body.id;

      await request(server)
        .post(`${API}/categories`)
        .set(as('a.owner'))
        .send({ name: 'Çok derin', parentId: ids.hotDrinks })
        .expect(400);
      await request(server)
        .post(`${API}/categories`)
        .set(as('a.owner'))
        .send({ name: 'ana yemekler' })
        .expect(409);
      // Same name under a different parent is fine.
      await request(server)
        .post(`${API}/categories`)
        .set(as('a.owner'))
        .send({ name: 'Ana Yemekler', parentId: ids.drinks })
        .expect(201);
    });

    it('requires a tenant-wide grant to edit categories', async () => {
      await request(server)
        .post(`${API}/categories`)
        .set(as('a.bm'))
        .send({ name: 'Şube kategorisi' })
        .expect(403);
      await request(server).get(`${API}/categories`).set(as('a.waiter')).expect(200);
    });

    it('reorders siblings only as a complete level', async () => {
      await request(server)
        .post(`${API}/categories/reorder`)
        .set(as('a.owner'))
        .send({ ids: [ids.drinks, ids.mains] })
        .expect(204);
      const list = await request(server).get(`${API}/categories`).set(as('a.owner')).expect(200);
      const top = list.body.filter((c: { parentId: string | null }) => c.parentId === null);
      expect(top.map((c: { id: string }) => c.id)).toEqual([ids.drinks, ids.mains]);
      await request(server)
        .post(`${API}/categories/reorder`)
        .set(as('a.owner'))
        .send({ ids: [ids.mains] })
        .expect(400);
      await request(server)
        .post(`${API}/categories/reorder`)
        .set(as('a.owner'))
        .send({ ids: [ids.mains, ids.hotDrinks] })
        .expect(400);
    });

    it('isolates categories between tenants', async () => {
      const other = await request(server).get(`${API}/categories`).set(as('b.owner')).expect(200);
      expect(other.body.map((c: { id: string }) => c.id)).not.toContain(ids.mains);
      await request(server)
        .patch(`${API}/categories/${ids.mains}`)
        .set(as('b.owner'))
        .send({ name: 'Ele geçirildi' })
        .expect(404);
    });
  });

  describe('modifier groups', () => {
    it('creates a group with options and validates selection rules', async () => {
      const res = await request(server)
        .post(`${API}/modifier-groups`)
        .set(as('a.owner'))
        .send({
          name: 'Ekstralar',
          kind: 'add_on',
          minSelect: 0,
          maxSelect: 3,
          modifiers: [
            { name: 'Kaşar', priceDeltaMinor: 2500 },
            { name: 'Jalapeno', priceDeltaMinor: 1500 },
          ],
        })
        .expect(201);
      ids.extras = res.body.id;
      expect(res.body.modifiers.map((m: { name: string }) => m.name)).toEqual([
        'Kaşar',
        'Jalapeno',
      ]);

      await request(server)
        .post(`${API}/modifier-groups`)
        .set(as('a.owner'))
        .send({
          name: 'Pişirme',
          kind: 'choice',
          minSelect: 1,
          maxSelect: 2,
          modifiers: [{ name: 'Az' }, { name: 'Orta' }],
        })
        .expect(400);
    });

    it('updates options in place, keeping ids of kept options', async () => {
      const before = await request(server)
        .get(`${API}/modifier-groups`)
        .set(as('a.owner'))
        .expect(200);
      const group = before.body.find((g: { id: string }) => g.id === ids.extras);
      const kasar = group.modifiers[0];
      const res = await request(server)
        .put(`${API}/modifier-groups/${ids.extras}`)
        .set(as('a.owner'))
        .send({
          name: 'Burger Ekstraları',
          kind: 'add_on',
          minSelect: 0,
          maxSelect: 2,
          modifiers: [
            { id: kasar.id, name: 'Kaşar', priceDeltaMinor: 3000 },
            { name: 'Karamelize soğan', priceDeltaMinor: 2000 },
          ],
        })
        .expect(200);
      expect(res.body.modifiers).toHaveLength(2);
      expect(res.body.modifiers[0]).toMatchObject({ id: kasar.id, priceDeltaMinor: 3000 });
    });
  });

  describe('products', () => {
    it('creates a product with variants, extras, allergens, ingredients and nutrition', async () => {
      const res = await request(server)
        .post(`${API}/products`)
        .set(as('a.owner'))
        .send(
          product({
            modifierGroupIds: [ids.extras],
            variants: [
              { name: 'Tek', priceMinor: 32000, isDefault: true },
              { name: 'Duble', priceMinor: 45000 },
            ],
          }),
        )
        .expect(201);
      ids.kofte = res.body.id;
      expect(res.body).toMatchObject({
        slug: 'izgara-kofte',
        categoryName: 'Ana Yemekler',
        modifierGroupIds: [ids.extras],
        allergens: [{ code: 'gluten', presence: 'contains' }],
        nutrition: { basis: 'per_serving', energyKcal: 540, proteinG: 34.5, fatG: null },
      });
      expect(res.body.variants.map((v: { name: string }) => v.name)).toEqual(['Tek', 'Duble']);
      expect(res.body.ingredients).toEqual([
        { name: 'Dana kıyma', isRemovable: false },
        { name: 'Soğan', isRemovable: true },
      ]);
    });

    it('rejects duplicate slugs, unknown allergens and foreign categories', async () => {
      const dup = await request(server)
        .post(`${API}/products`)
        .set(as('a.owner'))
        .send(product({ name: 'Başka köfte' }))
        .expect(409);
      expect(dup.body.details?.[0]?.path).toBe('slug');
      await request(server)
        .post(`${API}/products`)
        .set(as('a.owner'))
        .send(product({ slug: 'x-1', allergens: [{ code: 'kryptonite', presence: 'contains' }] }))
        .expect(400);
      await request(server)
        .post(`${API}/products`)
        .set(as('b.owner'))
        .send(product({ slug: 'x-2' }))
        .expect(404);
      await request(server)
        .post(`${API}/products`)
        .set(as('a.bm'))
        .send(product({ slug: 'x-3' }))
        .expect(403);
    });

    it('edits variants keeping ids, and swaps names without conflicts', async () => {
      const current = await request(server)
        .get(`${API}/products/${ids.kofte}`)
        .set(as('a.owner'))
        .expect(200);
      const [tek, duble] = current.body.variants;
      const res = await request(server)
        .put(`${API}/products/${ids.kofte}`)
        .set(as('a.owner'))
        .send(
          product({
            basePriceMinor: 33000,
            modifierGroupIds: [],
            variants: [
              { id: tek.id, name: 'Duble', priceMinor: 46000 },
              { id: duble.id, name: 'Tek', priceMinor: 33000, isDefault: true },
            ],
            nutrition: null,
          }),
        )
        .expect(200);
      expect(res.body.variants.map((v: { id: string; name: string }) => [v.id, v.name])).toEqual([
        [tek.id, 'Duble'],
        [duble.id, 'Tek'],
      ]);
      expect(res.body.variants.find((v: { isDefault: boolean }) => v.isDefault).id).toBe(duble.id);
      expect(res.body.nutrition).toBeNull();
      expect(res.body.modifierGroupIds).toEqual([]);

      const audit = await db.auditLog.findFirst({
        where: { tenantId: a.tenantId, action: 'product.updated', entityId: ids.kofte },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit?.before).toMatchObject({ price: 32000 });
      expect(audit?.after).toMatchObject({ price: 33000 });
    });

    it('lists, searches and quick-toggles products', async () => {
      const second = await request(server)
        .post(`${API}/products`)
        .set(as('a.owner'))
        .send(
          product({
            name: 'Ayran',
            slug: 'ayran',
            categoryId: ids.drinks,
            stationType: 'beverage',
            allergens: [{ code: 'milk', presence: 'contains' }],
            ingredients: [],
            nutrition: null,
          }),
        )
        .expect(201);
      ids.ayran = second.body.id;
      const list = await request(server)
        .get(`${API}/products`)
        .query({ search: 'köf' })
        .set(as('a.waiter'))
        .expect(200);
      expect(list.body.total).toBe(1);
      expect(list.body.items[0]).toMatchObject({ id: ids.kofte, variantCount: 2 });

      await request(server)
        .patch(`${API}/products/${ids.ayran}`)
        .set(as('a.owner'))
        .send({ stockStatus: 'out_of_stock' })
        .expect(200);
      const inactive = await request(server)
        .get(`${API}/products`)
        .query({ active: 'false' })
        .set(as('a.owner'))
        .expect(200);
      expect(inactive.body.total).toBe(0);
    });

    it('refuses to delete a category that still has products, then soft-deletes products', async () => {
      await request(server)
        .delete(`${API}/categories/${ids.drinks}`)
        .set(as('a.owner'))
        .expect(409);
      const extra = await request(server)
        .post(`${API}/products`)
        .set(as('a.owner'))
        .send(
          product({
            name: 'Geçici',
            slug: 'gecici',
            allergens: [],
            ingredients: [],
            nutrition: null,
          }),
        )
        .expect(201);
      await request(server)
        .delete(`${API}/products/${extra.body.id}`)
        .set(as('a.owner'))
        .expect(204);
      await request(server).get(`${API}/products/${extra.body.id}`).set(as('a.owner')).expect(404);
      const row = await db.product.findUniqueOrThrow({ where: { id: extra.body.id } });
      expect(row.deletedAt).not.toBeNull();
      expect(row.slug).toMatch(/^gecici--silindi-/);
      // The slug is free again.
      await request(server)
        .post(`${API}/products`)
        .set(as('a.owner'))
        .send(
          product({
            name: 'Geçici',
            slug: 'gecici',
            allergens: [],
            ingredients: [],
            nutrition: null,
          }),
        )
        .expect(201);
    });
  });

  describe('images', () => {
    it('converts uploads to WebP without metadata and serves them publicly', async () => {
      const photo = await sharp({
        create: { width: 2000, height: 1500, channels: 3, background: '#d35400' },
      })
        .jpeg()
        .withExif({ IFD0: { Artist: 'gizli' } })
        .toBuffer();
      const res = await request(server)
        .put(`${API}/products/${ids.kofte}/image`)
        .set(as('a.owner'))
        .attach('file', photo, { filename: 'kofte.jpg', contentType: 'image/jpeg' })
        .expect(200);
      expect(res.body.image).toMatchObject({ width: 1600, height: 1200 });
      const url: string = res.body.image.url;
      expect(url).toMatch(/^\/media\/t\/[0-9a-f]{32}\/[0-9a-f]{32}\.webp$/);

      const media = await request(server).get(`${API}${url}`).expect(200);
      expect(media.headers['content-type']).toBe('image/webp');
      expect(media.headers['cache-control']).toContain('immutable');
      expect(media.headers['x-content-type-options']).toBe('nosniff');
      const meta = await sharp(media.body as Buffer).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.exif).toBeUndefined();
      ids.firstImageUrl = url;
    });

    it('replaces the old image and removes it', async () => {
      const png = await sharp({
        create: { width: 300, height: 300, channels: 3, background: '#2c3e50' },
      })
        .png()
        .toBuffer();
      const res = await request(server)
        .put(`${API}/products/${ids.kofte}/image`)
        .set(as('a.owner'))
        .attach('file', png, 'kare.png')
        .expect(200);
      expect(res.body.image.url).not.toBe(ids.firstImageUrl);
      await request(server).get(`${API}${ids.firstImageUrl}`).expect(404);
      await request(server).get(`${API}${res.body.image.url}`).expect(200);

      await request(server)
        .delete(`${API}/products/${ids.kofte}/image`)
        .set(as('a.owner'))
        .expect(204);
      await request(server).get(`${API}${res.body.image.url}`).expect(404);
    });

    it('rejects disguised and oversized files', async () => {
      await request(server)
        .put(`${API}/products/${ids.kofte}/image`)
        .set(as('a.owner'))
        .attach(
          'file',
          Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
          {
            filename: 'x.png',
            contentType: 'image/png',
          },
        )
        .expect(400);
      await request(server)
        .put(`${API}/products/${ids.kofte}/image`)
        .set(as('a.owner'))
        .attach('file', Buffer.alloc(6 * 1024 * 1024, 1), 'big.jpg')
        .expect(413);
      await request(server)
        .put(`${API}/products/${ids.kofte}/image`)
        .set(as('a.waiter'))
        .attach('file', Buffer.from('x'), 'x.jpg')
        .expect(403);
      await request(server).get(`${API}/media/../../etc/passwd`).expect(404);
      await request(server).get(`${API}/media/t/abc/def.webp`).expect(404);
    });

    it('uploads category images', async () => {
      const img = await sharp({
        create: { width: 640, height: 480, channels: 3, background: '#16a085' },
      })
        .webp()
        .toBuffer();
      const res = await request(server)
        .put(`${API}/categories/${ids.mains}/image`)
        .set(as('a.owner'))
        .attach('file', img, 'kategori.webp')
        .expect(200);
      expect(res.body.image).toMatchObject({ width: 640, height: 480 });
    });
  });

  describe('branch menu', () => {
    it('defaults to available and applies branch overrides within scope', async () => {
      const branch = a.branches[0]!.id;
      const menu = await request(server)
        .get(`${API}/branches/${branch}/menu`)
        .set(as('a.bm'))
        .expect(200);
      const ayran = menu.body.categories
        .flatMap((c: { products: { id: string }[] }) => c.products)
        .find((p: { id: string }) => p.id === ids.ayran);
      expect(ayran).toMatchObject({
        isAvailable: true,
        priceOverrideMinor: null,
        stockStatus: 'in_stock',
      });

      const upd = await request(server)
        .put(`${API}/branches/${branch}/products/${ids.ayran}`)
        .set(as('a.bm'))
        .send({ priceOverrideMinor: 4500, stockStatus: 'low' })
        .expect(200);
      expect(upd.body).toMatchObject({
        priceOverrideMinor: 4500,
        stockStatus: 'low',
        isAvailable: true,
      });

      await request(server)
        .put(`${API}/branches/${branch}/products/${ids.kofte}`)
        .set(as('a.bm'))
        .send({ priceOverrideMinor: 1000 })
        .expect(400);
      await request(server)
        .put(`${API}/branches/${branch}/products/${ids.kofte}`)
        .set(as('a.bm'))
        .send({ isAvailable: false })
        .expect(200);

      // Other branch: no grant for the branch manager, not visible either.
      await request(server)
        .put(`${API}/branches/${a.branches[1]!.id}/products/${ids.ayran}`)
        .set(as('a.bm'))
        .send({ isAvailable: false })
        .expect(403);
      await request(server)
        .get(`${API}/branches/${a.branches[1]!.id}/menu`)
        .set(as('a.bm'))
        .expect(404);
      await request(server)
        .put(`${API}/branches/${branch}/products/${ids.ayran}`)
        .set(as('a.waiter'))
        .send({ isAvailable: false })
        .expect(403);
      await request(server).get(`${API}/branches/${branch}/menu`).set(as('b.owner')).expect(404);
    });
  });

  describe('CSV import/export', () => {
    it('exports with Turkish formatting', async () => {
      const res = await request(server)
        .get(`${API}/products/export`)
        .set(as('a.owner'))
        .expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      const text: string = res.text;
      expect(text.charCodeAt(0)).toBe(0xfeff);
      expect(text).toContain('kategori;ad;kisa_ad');
      expect(text).toContain('İçecekler;Ayran;ayran');
      expect(text).toContain('330,00;10;sicak');
    });

    it('validates in dry run, refuses files with errors and applies valid files', async () => {
      const header = 'kategori;ad;kisa_ad;fiyat;kdv_yuzde;istasyon;alerjenler';
      const bad = [header, 'Yok;X;x;10;10;sicak;', 'İçecekler;Su;su;abc;10;icecek;'].join('\n');
      const badRes = await request(server)
        .post(`${API}/products/import`)
        .query({ dryRun: 'false' })
        .set(as('a.owner'))
        .attach('file', Buffer.from(bad), 'menu.csv')
        .expect(201);
      expect(badRes.body).toMatchObject({ dryRun: true, failed: 2 });
      expect(await db.product.count({ where: { tenantId: a.tenantId, slug: 'su' } })).toBe(0);

      const good = [
        header,
        'İçecekler;Su;su;15;10;İçecek;',
        'içecekler;Ayran (büyük);ayran;55,50;10;icecek;milk',
      ].join('\r\n');
      const dry = await request(server)
        .post(`${API}/products/import`)
        .set(as('a.owner'))
        .attach('file', Buffer.from(good), 'menu.csv')
        .expect(201);
      expect(dry.body).toMatchObject({ dryRun: true, created: 1, updated: 1, failed: 0 });
      expect(await db.product.count({ where: { tenantId: a.tenantId, slug: 'su' } })).toBe(0);

      const applied = await request(server)
        .post(`${API}/products/import`)
        .query({ dryRun: 'false' })
        .set(as('a.owner'))
        .attach('file', Buffer.from(good), 'menu.csv')
        .expect(201);
      expect(applied.body).toMatchObject({ dryRun: false, created: 1, updated: 1 });
      const ayran = await db.product.findUniqueOrThrow({ where: { id: ids.ayran } });
      expect(ayran).toMatchObject({ name: 'Ayran (büyük)', basePriceMinor: 5550 });

      await request(server)
        .post(`${API}/products/import`)
        .set(as('a.bm'))
        .attach('file', Buffer.from(good), 'menu.csv')
        .expect(403);
    });
  });
});
