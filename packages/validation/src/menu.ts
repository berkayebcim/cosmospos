import { z } from 'zod';
import { idSchema, paginationSchema, taxRateBpsSchema } from './common';
import { booleanQuery, searchText } from './admin';

/** Phase 4 — menu, categories, products, extras, branch availability. */

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/** Upper bound for a single menu price: 1.000.000,00 in minor units. */
const priceMinor = z.number().int().min(0).max(100_000_000);

export const productSlugSchema = z
  .string()
  .trim()
  .min(2)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Yalnızca küçük harf, rakam ve tire kullanılabilir');

export const STATION_TYPES = ['hot', 'cold', 'beverage', 'dessert', 'other'] as const;
export const STOCK_STATUSES = ['in_stock', 'low', 'out_of_stock'] as const;

// --- Categories ----------------------------------------------------------------------

export const categoryCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: text(500),
  parentId: idSchema.nullish().transform((v) => v ?? null),
  isActive: z.boolean().default(true),
});
export const categoryUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: text(500).optional(),
    parentId: idSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Değişiklik yok' });

/** New order of sibling items (categories or products) — every id once. */
export const reorderSchema = z.object({
  ids: z
    .array(idSchema)
    .min(1)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'Aynı kayıt iki kez gönderildi',
    }),
});

// --- Extras (modifier groups) -------------------------------------------------------

const modifierSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(120),
  priceDeltaMinor: priceMinor,
  isActive: z.boolean().default(true),
});

export const modifierGroupSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    /** add_on: optional extras (checkboxes); choice: pick exactly one or none (radio). */
    kind: z.enum(['add_on', 'choice']),
    minSelect: z.number().int().min(0).max(20),
    maxSelect: z.number().int().min(1).max(50).nullable(),
    isActive: z.boolean().default(true),
    modifiers: z.array(modifierSchema).min(1).max(50),
  })
  .superRefine((g, ctx) => {
    if (g.maxSelect !== null && g.maxSelect < g.minSelect) {
      ctx.addIssue({
        code: 'custom',
        path: ['maxSelect'],
        message: 'En fazla seçim, en az seçimden küçük olamaz',
      });
    }
    if (g.kind === 'choice' && g.maxSelect !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['maxSelect'],
        message: 'Tek seçimli grupta en fazla seçim 1 olmalı',
      });
    }
    const active = g.modifiers.filter((m) => m.isActive).length;
    if (g.minSelect > active) {
      ctx.addIssue({
        code: 'custom',
        path: ['minSelect'],
        message: 'En az seçim, aktif seçenek sayısından fazla olamaz',
      });
    }
    const names = g.modifiers.map((m) => m.name.toLocaleLowerCase('tr-TR'));
    if (new Set(names).size !== names.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['modifiers'],
        message: 'Seçenek adları tekrar edemez',
      });
    }
  });

// --- Products ------------------------------------------------------------------------

const variantSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(80),
  priceMinor,
  weightGrams: z.number().int().min(1).max(100_000).nullable().default(null),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

const nutritionValue = z.number().min(0).max(100_000).nullable().default(null);
/** NULL = unknown (shown as "Bilgi yok"), never coerced to 0. */
export const nutritionSchema = z.object({
  basis: z.enum(['per_serving', 'per_100g']).default('per_serving'),
  energyKcal: nutritionValue,
  proteinG: nutritionValue,
  carbohydrateG: nutritionValue,
  fatG: nutritionValue,
  saturatedFatG: nutritionValue,
  sugarG: nutritionValue,
  fiberG: nutritionValue,
  saltG: nutritionValue,
});

export const productSchema = z
  .object({
    categoryId: idSchema,
    name: z.string().trim().min(2).max(160),
    slug: productSlugSchema,
    description: text(2000),
    basePriceMinor: priceMinor,
    taxRateBps: taxRateBpsSchema,
    weightGrams: z.number().int().min(1).max(100_000).nullable().default(null),
    portionLabel: text(80),
    servingSize: text(80),
    ingredientsText: text(2000),
    prepTimeMinutes: z.number().int().min(0).max(600).nullable().default(null),
    stationType: z.enum(STATION_TYPES),
    stockStatus: z.enum(STOCK_STATUSES).default('in_stock'),
    isActive: z.boolean().default(true),
    variants: z.array(variantSchema).max(20).default([]),
    modifierGroupIds: z.array(idSchema).max(20).default([]),
    allergens: z
      .array(
        z.object({
          code: z.string().min(2).max(32),
          presence: z.enum(['contains', 'may_contain']),
        }),
      )
      .max(30)
      .default([]),
    ingredients: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(120),
          isRemovable: z.boolean().default(false),
        }),
      )
      .max(40)
      .default([]),
    nutrition: nutritionSchema.nullable().default(null),
  })
  .superRefine((p, ctx) => {
    const variantNames = p.variants.map((v) => v.name.toLocaleLowerCase('tr-TR'));
    if (new Set(variantNames).size !== variantNames.length) {
      ctx.addIssue({ code: 'custom', path: ['variants'], message: 'Varyant adları tekrar edemez' });
    }
    const defaults = p.variants.filter((v) => v.isDefault).length;
    if (p.variants.length > 0 && defaults !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['variants'],
        message: 'Tam olarak bir varsayılan varyant seçin',
      });
    }
    if (new Set(p.modifierGroupIds).size !== p.modifierGroupIds.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['modifierGroupIds'],
        message: 'Aynı ekstra grubu iki kez eklenemez',
      });
    }
    const codes = p.allergens.map((a) => a.code);
    if (new Set(codes).size !== codes.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['allergens'],
        message: 'Aynı alerjen iki kez eklenemez',
      });
    }
    const ingredientNames = p.ingredients.map((i) => i.name.toLocaleLowerCase('tr-TR'));
    if (new Set(ingredientNames).size !== ingredientNames.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['ingredients'],
        message: 'Aynı malzeme iki kez eklenemez',
      });
    }
  });

/** Quick changes from list screens. */
export const productPatchSchema = z
  .object({
    isActive: z.boolean().optional(),
    stockStatus: z.enum(STOCK_STATUSES).optional(),
    categoryId: idSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Değişiklik yok' });

export const productQuerySchema = paginationSchema.extend({
  search: searchText,
  categoryId: idSchema.optional(),
  active: booleanQuery,
});

// --- Branch availability ---------------------------------------------------------------

export const branchProductUpdateSchema = z
  .object({
    isAvailable: z.boolean().optional(),
    /** NULL clears the override (base/variant price applies). */
    priceOverrideMinor: priceMinor.nullable().optional(),
    stockStatus: z.enum(STOCK_STATUSES).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Değişiklik yok' });

// --- CSV import ------------------------------------------------------------------------

export const productImportQuerySchema = z.object({
  /** true: validate and report only, nothing is written. */
  dryRun: booleanQuery.transform((v) => v ?? true),
});
