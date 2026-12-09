import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, bearer, createTenant, login, type TenantFixture } from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

describe('Phase 5 tables, QR codes and guest menu (integration)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  const db = createTestPrisma();
  let a: TenantFixture;
  let b: TenantFixture;
  const t: Record<string, string> = {};
  const as = (key: string) => bearer(t[key]!);
  const ids: Record<string, string> = {};
  let token = '';

  beforeAll(async () => {
    app = await createTestApp();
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

    // A small menu for the guest view.
    const cat = await db.category.create({ data: { tenantId: a.tenantId, name: 'Ana' } });
    const hidden = await db.category.create({
      data: { tenantId: a.tenantId, name: 'Gizli', isActive: false },
    });
    const p1 = await db.product.create({
      data: {
        tenantId: a.tenantId,
        categoryId: cat.id,
        name: 'Köfte',
        slug: 'kofte',
        basePriceMinor: 30000,
        taxRateBps: 1000,
        stationType: 'hot',
      },
    });
    ids.kofte = p1.id;
    const p2 = await db.product.create({
      data: {
        tenantId: a.tenantId,
        categoryId: cat.id,
        name: 'Şube dışı',
        slug: 'sube-disi',
        basePriceMinor: 1000,
        taxRateBps: 1000,
        stationType: 'hot',
      },
    });
    ids.notHere = p2.id;
    await db.product.create({
      data: {
        tenantId: a.tenantId,
        categoryId: hidden.id,
        name: 'Gizli ürün',
        slug: 'gizli',
        basePriceMinor: 1000,
        taxRateBps: 1000,
        stationType: 'hot',
      },
    });
    const branch = a.branches[0]!.id;
    await db.branchProduct.create({
      data: {
        tenantId: a.tenantId,
        branchId: branch,
        productId: p1.id,
        priceOverrideMinor: 32000,
        stockStatus: 'low',
      },
    });
    await db.branchProduct.create({
      data: { tenantId: a.tenantId, branchId: branch, productId: p2.id, isAvailable: false },
    });
  });

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });

  const table = (over: Record<string, unknown> = {}) => ({
    number: 1,
    capacity: 4,
    areaId: null,
    posX: 0,
    posY: 0,
    width: 2,
    height: 2,
    ...over,
  });

  it('manages areas and tables with a QR code per table', async () => {
    const branch = a.branches[0]!.id;
    const area = await request(server)
      .post(`${API}/branches/${branch}/areas`)
      .set(as('a.bm'))
      .send({ name: 'Bahçe' })
      .expect(201);
    ids.area = area.body.id;
    await request(server)
      .post(`${API}/branches/${branch}/areas`)
      .set(as('a.bm'))
      .send({ name: 'Bahçe' })
      .expect(409);

    const created = await request(server)
      .post(`${API}/branches/${branch}/tables`)
      .set(as('a.bm'))
      .send(table({ areaId: ids.area, name: 'Pencere' }))
      .expect(201);
    ids.t1 = created.body.id;
    expect(created.body.qr.url).toMatch(/\/q\/[A-Za-z0-9_-]{24}$/);
    token = created.body.qr.token;

    const dup = await request(server)
      .post(`${API}/branches/${branch}/tables`)
      .set(as('a.bm'))
      .send(table())
      .expect(409);
    expect(dup.body.details?.[0]?.path).toBe('number');
    const t2 = await request(server)
      .post(`${API}/branches/${branch}/tables`)
      .set(as('a.bm'))
      .send(table({ number: 2, posX: 3 }))
      .expect(201);
    ids.t2 = t2.body.id;

    await request(server)
      .post(`${API}/branches/${branch}/tables`)
      .set(as('a.bm'))
      .send(table({ number: 3, posX: 23 }))
      .expect(400);

    const plan = await request(server)
      .get(`${API}/branches/${branch}/floor-plan`)
      .set(as('a.waiter'))
      .expect(200);
    expect(plan.body.tables).toHaveLength(2);
    expect(plan.body.areas[0]).toMatchObject({ name: 'Bahçe', tableCount: 1 });
  });

  it('enforces branch scope and tenant isolation', async () => {
    const other = a.branches[1]!.id;
    await request(server)
      .post(`${API}/branches/${other}/tables`)
      .set(as('a.bm'))
      .send(table())
      .expect(403);
    await request(server).get(`${API}/branches/${other}/floor-plan`).set(as('a.bm')).expect(404);
    await request(server)
      .post(`${API}/branches/${a.branches[0]!.id}/tables`)
      .set(as('a.waiter'))
      .send(table({ number: 9 }))
      .expect(403);
    await request(server)
      .get(`${API}/branches/${a.branches[0]!.id}/floor-plan`)
      .set(as('b.owner'))
      .expect(404);
    await request(server)
      .put(`${API}/branches/${b.branches[0]!.id}/tables/${ids.t1}`)
      .set(as('b.owner'))
      .send(table())
      .expect(404);
  });

  it('saves the floor plan layout and refuses overlaps', async () => {
    const branch = a.branches[0]!.id;
    const lay = await request(server)
      .put(`${API}/branches/${branch}/tables/layout`)
      .set(as('a.bm'))
      .send({ tables: [{ id: ids.t2, posX: 10, posY: 5, width: 3, height: 2 }] });
    expect(lay.status).toBe(204);
    const row = await db.diningTable.findUniqueOrThrow({ where: { id: ids.t2 } });
    expect(row).toMatchObject({ posX: 10, posY: 5, width: 3 });
    // t1 is in an area, t2 is not: both moved onto the same cells in the same area → overlap.
    await db.diningTable.update({ where: { id: ids.t2 }, data: { areaId: ids.area } });
    await request(server)
      .put(`${API}/branches/${branch}/tables/layout`)
      .set(as('a.bm'))
      .send({
        tables: [
          { id: ids.t1, posX: 0, posY: 0, width: 2, height: 2 },
          { id: ids.t2, posX: 1, posY: 1, width: 2, height: 2 },
        ],
      })
      .expect(400);
  });

  it('serves the guest menu for a valid QR code only', async () => {
    const res = await request(server).get(`${API}/public/qr/${token}/menu`).expect(200);
    expect(res.body.table).toMatchObject({ number: 1, name: 'Pencere' });
    expect(res.body.restaurant.name).toBeTruthy();
    const names = res.body.products.map((p: { name: string }) => p.name);
    expect(names).toEqual(['Köfte']);
    expect(res.body.products[0]).toMatchObject({ priceMinor: 32000, stockStatus: 'low' });
    expect(res.body.categories.map((c: { name: string }) => c.name)).toEqual(['Ana']);

    await request(server)
      .get(`${API}/public/qr/${'x'.repeat(24)}/menu`)
      .expect(404);
    await request(server).get(`${API}/public/qr/bad!/menu`).expect(400);
  });

  it('rotating the QR code invalidates the old one', async () => {
    const branch = a.branches[0]!.id;
    const rotated = await request(server)
      .post(`${API}/branches/${branch}/tables/${ids.t1}/qr/rotate`)
      .set(as('a.bm'))
      .expect(201);
    expect(rotated.body.qr.token).not.toBe(token);
    await request(server).get(`${API}/public/qr/${token}/menu`).expect(404);
    token = rotated.body.qr.token;
    await request(server).get(`${API}/public/qr/${token}/menu`).expect(200);
    expect(await db.qrCode.count({ where: { tableId: ids.t1, status: 'active' } })).toBe(1);
  });

  it('exports QR images and a printable PDF sheet', async () => {
    const branch = a.branches[0]!.id;
    const png = await request(server)
      .get(`${API}/branches/${branch}/tables/${ids.t1}/qr.png`)
      .set(as('a.bm'))
      .buffer(true)
      .expect(200);
    expect(png.headers['content-type']).toBe('image/png');
    expect((png.body as Buffer).subarray(1, 4).toString()).toBe('PNG');

    const pdf = await request(server)
      .get(`${API}/branches/${branch}/qr-sheet.pdf`)
      .set(as('a.bm'))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    await request(server)
      .get(`${API}/branches/${branch}/qr-sheet.pdf`)
      .set(as('a.waiter'))
      .expect(403);
  });

  it('deactivates tables with history instead of deleting them', async () => {
    const branch = a.branches[0]!.id;
    await db.tableSession.create({
      data: {
        tenantId: a.tenantId,
        branchId: branch,
        tableId: ids.t1!,
        status: 'closed',
        closedAt: new Date(),
      },
    });
    const res = await request(server)
      .delete(`${API}/branches/${branch}/tables/${ids.t1}`)
      .set(as('a.bm'))
      .expect(200);
    expect(res.body).toEqual({ deactivated: true });
    await request(server).get(`${API}/public/qr/${token}/menu`).expect(404);
    const gone = await request(server)
      .delete(`${API}/branches/${branch}/tables/${ids.t2}`)
      .set(as('a.bm'))
      .expect(200);
    expect(gone.body).toEqual({ deactivated: false });
  });
});
