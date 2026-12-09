import { BadRequestException, Injectable } from '@nestjs/common';
import type { ProductImportResult, ProductImportRowResult } from '@cosmospos/types';
import { productSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { formatMinorDecimal, parseCsv, parseDecimalToMinor, toCsv } from './csv.js';
import {
  baseData,
  DETAIL_SELECT,
  nextSortOrder,
  ProductsService,
  type ProductInput,
} from './products.service.js';

/** Column order of the export; the import accepts any order. */
export const CSV_COLUMNS = [
  'kategori',
  'ad',
  'kisa_ad',
  'aciklama',
  'fiyat',
  'kdv_yuzde',
  'istasyon',
  'gramaj',
  'porsiyon',
  'hazirlama_dk',
  'icindekiler',
  'alerjenler',
  'aktif',
] as const;
const REQUIRED = ['kategori', 'ad', 'kisa_ad', 'fiyat', 'kdv_yuzde', 'istasyon'];

const STATION_FROM_CSV: Record<string, ProductInput['stationType']> = {
  sicak: 'hot',
  soguk: 'cold',
  icecek: 'beverage',
  tatli: 'dessert',
  diger: 'other',
};
const STATION_TO_CSV = Object.fromEntries(
  Object.entries(STATION_FROM_CSV).map(([k, v]) => [v, k]),
) as Record<string, string>;
const MAX_IMPORT_ROWS = 1000;

/** "Sıcak" → "sicak": Turkish letters folded so either spelling is accepted. */
function fold(s: string): string {
  return s
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u');
}

const FALSY = new Set(['hayir', 'false', '0', 'pasif', 'no']);

/**
 * Menu CSV. Import creates or updates products by `kisa_ad`; only base fields
 * and allergens are touched (variants, extras, nutrition and images stay).
 * The whole file is one transaction and nothing is written while any row has
 * an error. `dryRun` (the default) only reports what would happen.
 */
@Injectable()
export class ProductCsvService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly products: ProductsService,
  ) {}

  async export(auth: AuthContext): Promise<string> {
    const tenantId = tenantOf(auth);
    const rows = await this.prisma.withTenant(tenantId, (tx) =>
      tx.product.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }],
        select: DETAIL_SELECT,
      }),
    );
    return toCsv([
      [...CSV_COLUMNS],
      ...rows.map((p) => [
        p.category.name,
        p.name,
        p.slug,
        p.description,
        formatMinorDecimal(p.basePriceMinor),
        String(p.taxRateBps / 100).replace('.', ','),
        STATION_TO_CSV[p.stationType] ?? 'diger',
        p.weightGrams,
        p.portionLabel,
        p.prepTimeMinutes,
        p.ingredientsText,
        p.allergens
          .map((a) => `${a.allergen.code}${a.presence === 'may_contain' ? '?' : ''}`)
          .sort()
          .join('|'),
        p.isActive ? 'evet' : 'hayır',
      ]),
    ]);
  }

  async import(
    auth: AuthContext,
    content: Buffer | undefined,
    dryRun: boolean,
    meta: RequestMeta,
  ): Promise<ProductImportResult> {
    assertCan(auth, 'product.edit', null);
    if (!content?.length) throw new BadRequestException('CSV dosyası seçin.');
    const tenantId = tenantOf(auth);
    let table: string[][];
    try {
      table = parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(content));
    } catch {
      throw new BadRequestException('Dosya okunamadı. UTF-8 kodlu bir CSV dosyası yükleyin.');
    }
    const [header, ...body] = table;
    if (!header) throw new BadRequestException('Dosya boş.');
    const cols = header.map((h) => fold(h));
    const missing = REQUIRED.filter((c) => !cols.includes(c));
    if (missing.length) throw new BadRequestException(`Eksik sütunlar: ${missing.join(', ')}`);
    if (body.length === 0) throw new BadRequestException('Dosyada ürün satırı yok.');
    if (body.length > MAX_IMPORT_ROWS) {
      throw new BadRequestException(
        `Tek seferde en fazla ${MAX_IMPORT_ROWS} satır içe aktarılabilir.`,
      );
    }

    return this.prisma.withTenant(tenantId, async (tx) => {
      const categories = await tx.category.findMany({
        where: { tenantId, deletedAt: null },
        select: { id: true, name: true },
      });
      const catByName = new Map(categories.map((c) => [fold(c.name), c.id]));
      const allergenCodes = new Set(
        (await tx.allergen.findMany({ select: { code: true } })).map((a) => a.code),
      );
      const existing = await tx.product.findMany({
        where: { tenantId, deletedAt: null },
        select: { id: true, slug: true },
      });
      const idBySlug = new Map(existing.map((p) => [p.slug, p.id]));
      const seen = new Set<string>();
      const rows: ProductImportRowResult[] = [];
      const valid: { input: ProductInput; id: string | undefined }[] = [];

      body.forEach((cells, i) => {
        const get = (c: string) => {
          const at = cols.indexOf(c);
          return at < 0 ? '' : (cells[at] ?? '').trim();
        };
        const errors: string[] = [];
        const slug = get('kisa_ad').toLowerCase() || null;
        if (slug && seen.has(slug)) errors.push('Aynı kısa ad dosyada birden fazla kez geçiyor');
        if (slug) seen.add(slug);

        const categoryId = catByName.get(fold(get('kategori')));
        if (!categoryId) errors.push(`Kategori bulunamadı: "${get('kategori')}"`);
        const price = parseDecimalToMinor(get('fiyat'));
        if (price === null) errors.push('Fiyat geçersiz');
        const taxRaw = get('kdv_yuzde').replace(',', '.');
        const taxPercent = Number(taxRaw);
        if (!taxRaw || !Number.isFinite(taxPercent)) errors.push('KDV oranı geçersiz');
        const station = STATION_FROM_CSV[fold(get('istasyon'))];
        if (!station) errors.push('İstasyon geçersiz (sicak, soguk, icecek, tatli, diger)');
        const allergens = get('alerjenler')
          .split('|')
          .map((a) => a.trim())
          .filter(Boolean)
          .map((a) => ({
            code: a.replace(/\?$/, ''),
            presence: a.endsWith('?') ? ('may_contain' as const) : ('contains' as const),
          }));
        for (const a of allergens) {
          if (!allergenCodes.has(a.code)) errors.push(`Bilinmeyen alerjen kodu: ${a.code}`);
        }
        const int = (v: string, label: string) => {
          if (!v) return null;
          const n = Number(v);
          if (!Number.isInteger(n)) errors.push(`${label} tam sayı olmalı`);
          return Number.isInteger(n) ? n : null;
        };
        const weightGrams = int(get('gramaj'), 'Gramaj');
        const prepTimeMinutes = int(get('hazirlama_dk'), 'Hazırlama süresi');

        const id = slug ? idBySlug.get(slug) : undefined;
        if (errors.length === 0) {
          const parsed = productSchema.safeParse({
            categoryId,
            name: get('ad'),
            slug,
            description: get('aciklama') || null,
            basePriceMinor: price,
            taxRateBps: Math.round(taxPercent * 100),
            stationType: station,
            weightGrams,
            portionLabel: get('porsiyon') || null,
            prepTimeMinutes,
            ingredientsText: get('icindekiler') || null,
            allergens,
            isActive: !FALSY.has(fold(get('aktif'))),
          });
          if (parsed.success) valid.push({ input: parsed.data, id });
          else {
            for (const issue of parsed.error.issues) {
              errors.push(`${issue.path.join('.') || 'satır'}: ${issue.message}`);
            }
          }
        }
        rows.push({
          line: i + 2,
          slug,
          action: errors.length ? 'error' : id ? 'update' : 'create',
          errors,
        });
      });

      const failed = rows.filter((r) => r.action === 'error').length;
      const created = rows.filter((r) => r.action === 'create').length;
      const updated = rows.filter((r) => r.action === 'update').length;
      if (dryRun || failed > 0) return { dryRun: true, created, updated, failed, rows };

      for (const { input, id } of valid) {
        if (id) {
          await tx.product.update({ where: { id }, data: baseData(input) });
          await this.products.writeAllergens(tx, id, input.allergens);
        } else {
          const p = await tx.product.create({
            data: {
              tenantId,
              ...baseData(input),
              sortOrder: await nextSortOrder(tx, tenantId, input.categoryId),
            },
            select: { id: true },
          });
          await this.products.writeAllergens(tx, p.id, input.allergens);
        }
      }
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'product.imported',
        entityType: 'product',
        entityId: null,
        after: { created, updated },
        meta,
      });
      return { dryRun: false, created, updated, failed: 0, rows };
    });
  }
}
