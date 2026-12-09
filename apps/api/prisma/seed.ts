/**
 * CosmosPos seed.
 *
 *  1. Reference data (idempotent, safe in every environment):
 *     allergens, permissions, system roles, plans + plan features.
 *  2. Demo data (development only, clearly marked is_demo / "DEMO"):
 *     "CosmosPos Demo Restaurant" with two branches, tables, QR codes,
 *     kitchen stations, menu, inventory, recipes and staff users.
 *
 * Demo users are created WITHOUT passwords (status "invited"). Credentials are
 * set through the invitation flow delivered in Phase 2 — no default passwords.
 */
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { PERMISSIONS, SYSTEM_ROLES, parseMajorToMinor } from '@cosmospos/shared';
import { createPrismaClient } from '../src/prisma/create-prisma-client.js';
import type { Prisma } from '../src/generated/prisma/client.js';

loadEnv({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

const connectionString = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
if (!connectionString)
  throw new Error('DATABASE_MIGRATION_URL (or DATABASE_URL) is required for seeding');

const prisma = createPrismaClient({ connectionString });
const TL = (major: string) => parseMajorToMinor(major);
const qrToken = () => randomBytes(24).toString('base64url'); // 192-bit

// 14 major allergens (Türk Gıda Kodeksi Etiketleme Yönetmeliği Ek-1 / EU 1169/2011 Annex II)
const ALLERGENS = [
  ['gluten', 'Gluten içeren tahıllar', 'Cereals containing gluten'],
  ['crustaceans', 'Kabuklular', 'Crustaceans'],
  ['eggs', 'Yumurta', 'Eggs'],
  ['fish', 'Balık', 'Fish'],
  ['peanuts', 'Yer fıstığı', 'Peanuts'],
  ['soybeans', 'Soya', 'Soybeans'],
  ['milk', 'Süt (laktoz dahil)', 'Milk'],
  ['nuts', 'Sert kabuklu meyveler', 'Tree nuts'],
  ['celery', 'Kereviz', 'Celery'],
  ['mustard', 'Hardal', 'Mustard'],
  ['sesame', 'Susam', 'Sesame'],
  ['sulphites', 'Sülfitler', 'Sulphur dioxide and sulphites'],
  ['lupin', 'Acı bakla (lupin)', 'Lupin'],
  ['molluscs', 'Yumuşakçalar', 'Molluscs'],
] as const;

interface PlanSeed {
  code: string;
  name: string;
  description: string;
  monthly: string;
  yearly: string;
  sortOrder: number;
  features: Record<string, { enabled?: boolean; limit?: number | null; text?: string }>;
}

// Prices are DEMO placeholders; Galaxy's Code sets real prices from the platform panel.
const PLANS: PlanSeed[] = [
  {
    code: 'starter',
    name: 'Starter',
    description:
      'Tek şubeli işletmeler için QR menü ve sipariş. (Demo fiyat — yayından önce belirlenmelidir.)',
    monthly: '0',
    yearly: '0',
    sortOrder: 1,
    features: {
      'limit.branches': { limit: 1 },
      'limit.users': { limit: 5 },
      'limit.tables': { limit: 20 },
      'module.qr_menu': {},
      'module.orders': {},
      'module.kitchen': {},
      'module.waiter': { enabled: false },
      'module.pos': { enabled: false },
      'module.stock': { enabled: false },
      'module.reports': {},
      'module.integrations': { enabled: false },
      'feature.white_label': { enabled: false },
      'support.level': { text: 'email' },
    },
  },
  {
    code: 'pro',
    name: 'Pro',
    description:
      'Tam operasyon: mutfak, garson, kasa, stok ve raporlar. (Demo fiyat — yayından önce belirlenmelidir.)',
    monthly: '0',
    yearly: '0',
    sortOrder: 2,
    features: {
      'limit.branches': { limit: 3 },
      'limit.users': { limit: 30 },
      'limit.tables': { limit: 150 },
      'module.qr_menu': {},
      'module.orders': {},
      'module.kitchen': {},
      'module.waiter': {},
      'module.pos': {},
      'module.stock': {},
      'module.reports': {},
      'module.integrations': {},
      'feature.white_label': { enabled: false },
      'support.level': { text: 'priority' },
    },
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    description:
      'Çok şubeli zincirler için sınırsız kullanım, white-label ve özel destek. (Fiyat teklif ile.)',
    monthly: '0',
    yearly: '0',
    sortOrder: 3,
    features: {
      'limit.branches': { limit: null },
      'limit.users': { limit: null },
      'limit.tables': { limit: null },
      'module.qr_menu': {},
      'module.orders': {},
      'module.kitchen': {},
      'module.waiter': {},
      'module.pos': {},
      'module.stock': {},
      'module.reports': {},
      'module.integrations': {},
      'feature.white_label': {},
      'support.level': { text: 'dedicated' },
    },
  },
];

async function seedReferenceData() {
  for (const [code, nameTr, nameEn] of ALLERGENS) {
    await prisma.allergen.upsert({
      where: { code },
      update: { nameTr, nameEn },
      create: { code, nameTr, nameEn },
    });
  }

  for (const perm of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key: perm.key },
      update: { group: perm.group, description: perm.description, scope: perm.scope },
      create: {
        key: perm.key,
        group: perm.group,
        description: perm.description,
        scope: perm.scope,
      },
    });
  }
  const permissionIds = new Map(
    (await prisma.permission.findMany({ select: { id: true, key: true } })).map((x) => [
      x.key,
      x.id,
    ]),
  );

  // System roles are templates with tenant_id NULL. Prisma cannot upsert on a
  // NULL compound key, so look up first.
  for (const role of SYSTEM_ROLES) {
    const existing = await prisma.role.findFirst({ where: { tenantId: null, key: role.key } });
    const saved = existing
      ? await prisma.role.update({
          where: { id: existing.id },
          data: { name: role.name, isSystem: true },
        })
      : await prisma.role.create({ data: { key: role.key, name: role.name, isSystem: true } });
    await prisma.rolePermission.deleteMany({ where: { roleId: saved.id } });
    await prisma.rolePermission.createMany({
      data: role.permissions.map((key) => ({
        roleId: saved.id,
        permissionId: permissionIds.get(key)!,
      })),
    });
  }

  for (const plan of PLANS) {
    const saved = await prisma.plan.upsert({
      where: { code: plan.code },
      update: { name: plan.name, description: plan.description, sortOrder: plan.sortOrder },
      create: {
        code: plan.code,
        name: plan.name,
        description: plan.description,
        priceMonthlyMinor: TL(plan.monthly),
        priceYearlyMinor: TL(plan.yearly),
        sortOrder: plan.sortOrder,
      },
    });
    for (const [key, f] of Object.entries(plan.features)) {
      const data = {
        enabled: f.enabled ?? true,
        limitValue: f.limit ?? null,
        textValue: f.text ?? null,
      };
      await prisma.planFeature.upsert({
        where: { planId_key: { planId: saved.id, key } },
        update: {},
        create: { planId: saved.id, key, ...data },
      });
    }
  }

  // Platform admin account (no password: activated via invitation in Phase 2).
  const adminEmail = (
    process.env.SEED_PLATFORM_ADMIN_EMAIL ?? 'platform-admin@cosmospos.local'
  ).toLowerCase();
  const platformRole = await prisma.role.findFirstOrThrow({
    where: { tenantId: null, key: 'platform_admin' },
  });
  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: { email: adminEmail, fullName: 'CosmosPos Platform Admin', status: 'invited' },
  });
  const hasRole = await prisma.userRole.findFirst({
    where: { userId: admin.id, roleId: platformRole.id },
  });
  if (!hasRole)
    await prisma.userRole.create({ data: { userId: admin.id, roleId: platformRole.id } });
}

// ---------------------------------------------------------------------------
// Demo tenant
// ---------------------------------------------------------------------------

interface ProductSeed {
  category: string;
  name: string;
  slug: string;
  description: string;
  price: string;
  taxBps?: number;
  station: 'hot' | 'cold' | 'beverage' | 'dessert' | 'other';
  weightGrams?: number;
  portion?: string;
  prep?: number;
  ingredientsText?: string;
  allergens?: { code: string; presence?: 'contains' | 'may_contain' }[];
  /** Demo nutrition values, per serving. Omitted => unknown (NULL). */
  nutrition?: Partial<
    Record<
      | 'energyKcal'
      | 'proteinG'
      | 'carbohydrateG'
      | 'fatG'
      | 'saturatedFatG'
      | 'sugarG'
      | 'fiberG'
      | 'saltG',
      number
    >
  >;
  variants?: { name: string; price: string; isDefault?: boolean }[];
  removable?: string[];
  fixedIngredients?: string[];
  modifierGroups?: string[];
}

const CATEGORIES = [
  'Başlangıçlar',
  'Burgerler',
  'Ana Yemekler',
  'Pizzalar',
  'Tatlılar',
  'İçecekler',
];

const PRODUCTS: ProductSeed[] = [
  {
    category: 'Başlangıçlar',
    name: 'Sezar Salata',
    slug: 'sezar-salata',
    description: 'Göbek marul, ızgara tavuk, parmesan, kruton ve sezar sos.',
    price: '245',
    station: 'cold',
    weightGrams: 320,
    portion: '1 porsiyon',
    prep: 8,
    ingredientsText:
      'Göbek marul, tavuk göğsü, parmesan peyniri, kruton, sezar sos (yumurta, hardal, ançüez).',
    allergens: [
      { code: 'gluten' },
      { code: 'milk' },
      { code: 'eggs' },
      { code: 'fish' },
      { code: 'mustard' },
    ],
    nutrition: { energyKcal: 480, proteinG: 32, carbohydrateG: 18, fatG: 30 },
    removable: ['Kruton', 'Parmesan'],
    fixedIngredients: ['Göbek marul', 'Tavuk göğsü'],
  },
  {
    category: 'Burgerler',
    name: 'Cheeseburger',
    slug: 'cheeseburger',
    description:
      '150 gr dana köfte, cheddar peyniri, turşu, soğan ve özel sos ile brioche ekmekte.',
    price: '320',
    station: 'hot',
    weightGrams: 350,
    portion: '1 adet + patates',
    prep: 15,
    ingredientsText:
      'Dana kıyma, brioche ekmek (buğday unu, yumurta, süt), cheddar peyniri, turşu, soğan, özel sos.',
    allergens: [
      { code: 'gluten' },
      { code: 'milk' },
      { code: 'eggs' },
      { code: 'mustard' },
      { code: 'sesame', presence: 'may_contain' },
    ],
    nutrition: {
      energyKcal: 780,
      proteinG: 41,
      carbohydrateG: 52,
      fatG: 44,
      saturatedFatG: 18,
      saltG: 2.6,
    },
    removable: ['Turşu', 'Soğan', 'Özel sos'],
    fixedIngredients: ['Dana köfte', 'Brioche ekmek', 'Cheddar peyniri'],
    modifierGroups: ['Burger Ekstraları', 'Yan İçecek'],
  },
  {
    category: 'Ana Yemekler',
    name: 'Izgara Tavuk',
    slug: 'izgara-tavuk',
    description: 'Marine edilmiş tavuk göğsü, mevsim sebzeleri ve tereyağlı pilav ile.',
    price: '365',
    station: 'hot',
    weightGrams: 420,
    portion: '1 porsiyon',
    prep: 20,
    ingredientsText: 'Tavuk göğsü, mevsim sebzeleri, pirinç, tereyağı, baharatlar.',
    allergens: [{ code: 'milk' }],
    // Nutrition intentionally unknown to demonstrate the "Bilgi yok" state.
  },
  {
    category: 'Pizzalar',
    name: 'Margherita Pizza',
    slug: 'margherita-pizza',
    description: 'San Marzano domates sosu, mozzarella ve taze fesleğen.',
    price: '340',
    station: 'hot',
    prep: 14,
    ingredientsText: 'Buğday unu, domates sosu, mozzarella, fesleğen, zeytinyağı.',
    allergens: [{ code: 'gluten' }, { code: 'milk' }],
    nutrition: { energyKcal: 850, proteinG: 34, carbohydrateG: 104, fatG: 30 },
    variants: [
      { name: 'Orta (28 cm)', price: '340', isDefault: true },
      { name: 'Büyük (34 cm)', price: '420' },
    ],
    modifierGroups: ['Pizza Ekstraları'],
  },
  {
    category: 'Tatlılar',
    name: 'Tiramisu',
    slug: 'tiramisu',
    description: 'Mascarpone, espresso ile ıslatılmış kedi dili ve kakao.',
    price: '195',
    station: 'dessert',
    weightGrams: 160,
    portion: '1 dilim',
    prep: 3,
    ingredientsText: 'Mascarpone peyniri, kedi dili bisküvi, espresso, yumurta, şeker, kakao.',
    allergens: [{ code: 'gluten' }, { code: 'milk' }, { code: 'eggs' }],
    nutrition: { energyKcal: 450, proteinG: 7, carbohydrateG: 38, fatG: 29, sugarG: 26 },
  },
  {
    category: 'İçecekler',
    name: 'Limonata',
    slug: 'limonata',
    description: 'Taze sıkılmış limon, nane ve az şeker.',
    price: '95',
    taxBps: 2000,
    station: 'beverage',
    prep: 3,
    ingredientsText: 'Limon suyu, su, şeker, nane.',
    allergens: [],
    nutrition: { energyKcal: 120, carbohydrateG: 30, sugarG: 28, proteinG: 0, fatG: 0 },
    variants: [
      { name: 'Küçük (330 ml)', price: '95', isDefault: true },
      { name: 'Büyük (500 ml)', price: '125' },
    ],
  },
];

interface ModifierSeed {
  name: string;
  price: string;
  /** Inventory item consumed when selected, quantity in that item's unit. */
  inventory?: string;
  qty?: string;
}

const MODIFIER_GROUPS: {
  name: string;
  kind: 'add_on' | 'choice';
  min: number;
  max: number;
  items: ModifierSeed[];
}[] = [
  {
    name: 'Burger Ekstraları',
    kind: 'add_on',
    min: 0,
    max: 3,
    items: [
      { name: 'Ek cheddar peyniri', price: '35', inventory: 'Cheddar peyniri', qty: '0.030' },
      { name: 'Ek köfte (150 gr)', price: '120', inventory: 'Dana kıyma', qty: '0.150' },
      { name: 'Karamelize soğan', price: '25' },
    ],
  },
  {
    name: 'Yan İçecek',
    kind: 'choice',
    min: 0,
    max: 1,
    items: [
      { name: 'Ayran', price: '45' },
      { name: 'Limonata (küçük)', price: '75' },
    ],
  },
  {
    name: 'Pizza Ekstraları',
    kind: 'add_on',
    min: 0,
    max: 4,
    items: [
      { name: 'Ek mozzarella', price: '45' },
      { name: 'Mantar', price: '30' },
      { name: 'Siyah zeytin', price: '25' },
    ],
  },
];

const INVENTORY = [
  { name: 'Dana kıyma', unit: 'kg' as const, cost: '650', min: '5' },
  { name: 'Brioche ekmek', unit: 'piece' as const, cost: '18', min: '40' },
  { name: 'Burger sosu', unit: 'kg' as const, cost: '220', min: '1' },
  { name: 'Cheddar peyniri', unit: 'kg' as const, cost: '480', min: '2' },
  { name: 'Mozzarella', unit: 'kg' as const, cost: '420', min: '3' },
  { name: 'Pizza hamuru', unit: 'piece' as const, cost: '22', min: '30' },
  { name: 'Limon', unit: 'kg' as const, cost: '60', min: '5' },
];

// Hamburger recipe from the product brief: 150 g köfte, 1 ekmek, 20 g sos, 30 g peynir.
const RECIPES: { product: string; variant?: string; items: [string, string][] }[] = [
  {
    product: 'cheeseburger',
    items: [
      ['Dana kıyma', '0.150'],
      ['Brioche ekmek', '1'],
      ['Burger sosu', '0.020'],
      ['Cheddar peyniri', '0.030'],
    ],
  },
  {
    product: 'margherita-pizza',
    variant: 'Orta (28 cm)',
    items: [
      ['Pizza hamuru', '1'],
      ['Mozzarella', '0.120'],
    ],
  },
  {
    product: 'margherita-pizza',
    variant: 'Büyük (34 cm)',
    items: [
      ['Pizza hamuru', '1'],
      ['Mozzarella', '0.180'],
    ],
  },
  { product: 'limonata', variant: 'Küçük (330 ml)', items: [['Limon', '0.080']] },
  { product: 'limonata', variant: 'Büyük (500 ml)', items: [['Limon', '0.120']] },
];

const STAFF = [
  {
    role: 'owner',
    email: 'sahip@demo.cosmospos.local',
    first: 'Demo',
    last: 'Restoran Sahibi',
    branch: null,
  },
  {
    role: 'manager',
    email: 'mudur@demo.cosmospos.local',
    first: 'Demo',
    last: 'Müdür',
    branch: null,
  },
  {
    role: 'cashier',
    email: 'kasa@demo.cosmospos.local',
    first: 'Demo',
    last: 'Kasa',
    branch: 'merkez',
  },
  {
    role: 'kitchen_lead',
    email: 'mutfak@demo.cosmospos.local',
    first: 'Demo',
    last: 'Mutfak',
    branch: 'merkez',
  },
  {
    role: 'waiter',
    email: 'garson@demo.cosmospos.local',
    first: 'Demo',
    last: 'Garson',
    branch: 'merkez',
  },
] as const;

async function seedDemoTenant() {
  const slug = 'cosmospos-demo';
  if (await prisma.tenant.findUnique({ where: { slug } })) {
    console.log('[seed] demo tenant already exists — skipping demo data');
    return;
  }

  await prisma.$transaction(
    async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: 'CosmosPos Demo Restaurant',
          slug,
          legalName: 'DEMO — gerçek bir işletme değildir',
          status: 'trial',
          isDemo: true,
          branding: { primaryColor: '#FF7800', showCosmosPosSignature: true },
        },
      });

      const pro = await tx.plan.findUniqueOrThrow({ where: { code: 'pro' } });
      const now = new Date();
      const trialEnd = new Date(now.getTime() + pro.trialDays * 86_400_000);
      await tx.subscription.create({
        data: {
          tenantId: tenant.id,
          planId: pro.id,
          status: 'trialing',
          trialEndsAt: trialEnd,
          currentPeriodStart: now,
          currentPeriodEnd: trialEnd,
        },
      });

      // Branches -------------------------------------------------------------
      const branchDefs = [
        {
          name: 'Merkez Şube',
          slug: 'merkez',
          city: 'İstanbul',
          district: 'Demo',
          tables: 8,
          areas: ['Salon', 'Bahçe'],
        },
        {
          name: 'Sahil Şube',
          slug: 'sahil',
          city: 'İzmir',
          district: 'Demo',
          tables: 6,
          areas: ['Teras'],
        },
      ];
      const branches = new Map<string, string>();
      for (const def of branchDefs) {
        const branch = await tx.branch.create({
          data: {
            tenantId: tenant.id,
            name: def.name,
            slug: def.slug,
            city: def.city,
            district: def.district,
            addressLine: 'DEMO adres',
            openingHours: Object.fromEntries(
              ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [
                d,
                [{ open: '09:00', close: '23:00' }],
              ]),
            ),
          },
        });
        branches.set(def.slug, branch.id);

        await tx.branchSequence.createMany({
          data: [
            { branchId: branch.id, key: 'order' },
            { branchId: branch.id, key: 'check' },
          ],
        });

        const stations: { name: string; type: 'hot' | 'cold' | 'beverage' | 'dessert' }[] = [
          { name: 'Sıcak Mutfak', type: 'hot' },
          { name: 'Soğuk Mutfak', type: 'cold' },
          { name: 'Bar / İçecek', type: 'beverage' },
          { name: 'Tatlı', type: 'dessert' },
        ];
        await tx.kitchenStation.createMany({
          data: stations.map((s, i) => ({
            tenantId: tenant.id,
            branchId: branch.id,
            ...s,
            sortOrder: i,
          })),
        });

        const areaIds: string[] = [];
        for (const [i, name] of def.areas.entries()) {
          const area = await tx.diningArea.create({
            data: { tenantId: tenant.id, branchId: branch.id, name, sortOrder: i },
          });
          areaIds.push(area.id);
        }
        for (let n = 1; n <= def.tables; n++) {
          const table = await tx.diningTable.create({
            data: {
              tenantId: tenant.id,
              branchId: branch.id,
              areaId: areaIds[(n - 1) % areaIds.length] ?? null,
              number: n,
              name: `Masa ${n}`,
              capacity: n % 3 === 0 ? 6 : 4,
              posX: ((n - 1) % 4) * 3,
              posY: Math.floor((n - 1) / 4) * 3,
            },
          });
          await tx.qrCode.create({
            data: { tenantId: tenant.id, branchId: branch.id, tableId: table.id, token: qrToken() },
          });
        }
      }

      // Menu -----------------------------------------------------------------
      const categoryIds = new Map<string, string>();
      for (const [i, name] of CATEGORIES.entries()) {
        const c = await tx.category.create({ data: { tenantId: tenant.id, name, sortOrder: i } });
        categoryIds.set(name, c.id);
      }

      const supplier = await tx.supplier.create({
        data: { tenantId: tenant.id, name: 'DEMO Gıda Tedarik', contactName: 'Demo Tedarikçi' },
      });
      const inventoryIds = new Map<string, string>();
      for (const item of INVENTORY) {
        const inv = await tx.inventoryItem.create({
          data: {
            tenantId: tenant.id,
            name: item.name,
            unit: item.unit,
            unitCostMinor: TL(item.cost),
            supplierId: supplier.id,
          },
        });
        inventoryIds.set(item.name, inv.id);
        for (const branchId of branches.values()) {
          await tx.inventoryStock.create({
            data: {
              tenantId: tenant.id,
              branchId,
              inventoryItemId: inv.id,
              quantity: '0',
              minimumQuantity: item.min,
            },
          });
        }
      }

      const groupIds = new Map<string, string>();
      for (const g of MODIFIER_GROUPS) {
        const group = await tx.modifierGroup.create({
          data: {
            tenantId: tenant.id,
            name: g.name,
            kind: g.kind,
            minSelect: g.min,
            maxSelect: g.max,
          },
        });
        groupIds.set(g.name, group.id);
        for (const [i, m] of g.items.entries()) {
          const inventory = m.inventory ? inventoryIds.get(m.inventory) : undefined;
          await tx.productModifier.create({
            data: {
              tenantId: tenant.id,
              modifierGroupId: group.id,
              name: m.name,
              priceDeltaMinor: TL(m.price),
              sortOrder: i,
              inventoryItemId: inventory ?? null,
              inventoryQuantity: m.qty ?? null,
            },
          });
        }
      }

      const allergenIds = new Map(
        (await tx.allergen.findMany({ select: { id: true, code: true } })).map((a) => [
          a.code,
          a.id,
        ]),
      );
      const ingredientIds = new Map<string, string>();
      const ingredientId = async (name: string) => {
        const existing = ingredientIds.get(name);
        if (existing) return existing;
        const created = await tx.ingredient.create({
          data: { tenantId: tenant.id, name, inventoryItemId: inventoryIds.get(name) ?? null },
        });
        ingredientIds.set(name, created.id);
        return created.id;
      };

      const productIds = new Map<string, string>();
      const variantIds = new Map<string, string>();
      for (const [i, p] of PRODUCTS.entries()) {
        const product = await tx.product.create({
          data: {
            tenantId: tenant.id,
            categoryId: categoryIds.get(p.category)!,
            name: p.name,
            slug: p.slug,
            description: p.description,
            basePriceMinor: TL(p.price),
            taxRateBps: p.taxBps ?? 1000,
            stationType: p.station,
            weightGrams: p.weightGrams ?? null,
            portionLabel: p.portion ?? null,
            prepTimeMinutes: p.prep ?? null,
            ingredientsText: p.ingredientsText ?? null,
            sortOrder: i,
          },
        });
        productIds.set(p.slug, product.id);

        for (const a of p.allergens ?? []) {
          await tx.productAllergen.create({
            data: {
              productId: product.id,
              allergenId: allergenIds.get(a.code)!,
              presence: a.presence ?? 'contains',
            },
          });
        }
        if (p.nutrition) {
          await tx.nutritionFact.create({
            data: {
              ...p.nutrition,
              productId: product.id,
            } satisfies Prisma.NutritionFactUncheckedCreateInput,
          });
        }
        for (const [vi, v] of (p.variants ?? []).entries()) {
          const variant = await tx.productVariant.create({
            data: {
              tenantId: tenant.id,
              productId: product.id,
              name: v.name,
              priceMinor: TL(v.price),
              isDefault: v.isDefault ?? false,
              sortOrder: vi,
            },
          });
          variantIds.set(`${p.slug}:${v.name}`, variant.id);
        }
        let order = 0;
        for (const name of p.fixedIngredients ?? []) {
          await tx.productIngredient.create({
            data: {
              productId: product.id,
              ingredientId: await ingredientId(name),
              sortOrder: order++,
            },
          });
        }
        for (const name of p.removable ?? []) {
          await tx.productIngredient.create({
            data: {
              productId: product.id,
              ingredientId: await ingredientId(name),
              isRemovable: true,
              sortOrder: order++,
            },
          });
        }
        for (const [gi, gName] of (p.modifierGroups ?? []).entries()) {
          await tx.productModifierGroup.create({
            data: { productId: product.id, modifierGroupId: groupIds.get(gName)!, sortOrder: gi },
          });
        }
        for (const branchId of branches.values()) {
          await tx.branchProduct.create({
            data: { tenantId: tenant.id, branchId, productId: product.id },
          });
        }
      }

      for (const r of RECIPES) {
        const recipe = await tx.recipe.create({
          data: {
            tenantId: tenant.id,
            productId: productIds.get(r.product)!,
            variantId: r.variant ? variantIds.get(`${r.product}:${r.variant}`)! : null,
          },
        });
        await tx.recipeItem.createMany({
          data: r.items.map(([name, qty]) => ({
            recipeId: recipe.id,
            inventoryItemId: inventoryIds.get(name)!,
            quantity: qty,
          })),
        });
      }

      // Staff -------------------------------------------------------------------
      const roles = new Map(
        (await tx.role.findMany({ where: { tenantId: null } })).map((r) => [r.key, r.id]),
      );
      for (const s of STAFF) {
        const user = await tx.user.create({
          data: {
            tenantId: tenant.id,
            email: s.email,
            fullName: `${s.first} ${s.last}`,
            status: 'invited',
          },
        });
        const branchId = s.branch ? branches.get(s.branch)! : null;
        await tx.userRole.create({
          data: { userId: user.id, roleId: roles.get(s.role)!, branchId },
        });
        await tx.employee.create({
          data: {
            tenantId: tenant.id,
            branchId: branchId ?? branches.get('merkez')!,
            userId: user.id,
            firstName: s.first,
            lastName: s.last,
            position: s.last,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          actorType: 'system',
          action: 'seed.demo_tenant.created',
          entityType: 'tenant',
          entityId: tenant.id,
          after: { slug, isDemo: true },
        },
      });
    },
    { timeout: 60_000 },
  );
  console.log('[seed] demo tenant "CosmosPos Demo Restaurant" created');
}

async function main() {
  await seedReferenceData();
  console.log('[seed] reference data ready (allergens, permissions, roles, plans)');
  if (process.env.NODE_ENV === 'production' && process.env.SEED_DEMO !== 'true') {
    console.log('[seed] production: demo data skipped (set SEED_DEMO=true to force)');
    return;
  }
  await seedDemoTenant();
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
