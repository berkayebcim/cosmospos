/** Shapes returned by the menu API (Phase 4). Money in minor units, dates ISO strings. */

import type { StationType } from './enums';
export type StockStatus = 'in_stock' | 'low' | 'out_of_stock';
export type AllergenPresence = 'contains' | 'may_contain';

export interface MediaRef {
  id: string;
  /** Path relative to the API base URL incl. prefix (`${NEXT_PUBLIC_API_URL}/media/<key>`); public, cacheable. */
  url: string;
  width: number | null;
  height: number | null;
}

export interface CategoryView {
  id: string;
  parentId: string | null;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  image: MediaRef | null;
  productCount: number;
}

export interface AllergenView {
  id: string;
  code: string;
  nameTr: string;
  nameEn: string;
}

export interface ModifierView {
  id: string;
  name: string;
  priceDeltaMinor: number;
  isActive: boolean;
  sortOrder: number;
}

export interface ModifierGroupView {
  id: string;
  name: string;
  kind: 'add_on' | 'choice';
  minSelect: number;
  maxSelect: number | null;
  isActive: boolean;
  modifiers: ModifierView[];
  productCount: number;
}

export interface ProductSummary {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  slug: string;
  basePriceMinor: number;
  taxRateBps: number;
  stationType: StationType;
  stockStatus: StockStatus;
  isActive: boolean;
  sortOrder: number;
  image: MediaRef | null;
  variantCount: number;
  allergenCodes: string[];
  updatedAt: string;
}

export interface NutritionView {
  basis: 'per_serving' | 'per_100g';
  energyKcal: number | null;
  proteinG: number | null;
  carbohydrateG: number | null;
  fatG: number | null;
  saturatedFatG: number | null;
  sugarG: number | null;
  fiberG: number | null;
  saltG: number | null;
}

export interface ProductDetail extends Omit<ProductSummary, 'variantCount' | 'allergenCodes'> {
  description: string | null;
  weightGrams: number | null;
  portionLabel: string | null;
  servingSize: string | null;
  ingredientsText: string | null;
  prepTimeMinutes: number | null;
  createdAt: string;
  variants: {
    id: string;
    name: string;
    priceMinor: number;
    weightGrams: number | null;
    isDefault: boolean;
    isActive: boolean;
  }[];
  modifierGroupIds: string[];
  allergens: { code: string; presence: AllergenPresence }[];
  ingredients: { name: string; isRemovable: boolean }[];
  nutrition: NutritionView | null;
}

export interface BranchMenuProduct {
  id: string;
  name: string;
  basePriceMinor: number;
  hasVariants: boolean;
  isActive: boolean;
  image: MediaRef | null;
  /** Branch level (defaults when no branch row exists). */
  isAvailable: boolean;
  priceOverrideMinor: number | null;
  stockStatus: StockStatus;
}

export interface BranchMenu {
  branch: { id: string; name: string; currency: string };
  categories: {
    id: string;
    parentId: string | null;
    name: string;
    isActive: boolean;
    products: BranchMenuProduct[];
  }[];
}

export interface ProductImportRowResult {
  line: number;
  slug: string | null;
  action: 'create' | 'update' | 'error';
  errors: string[];
}

export interface ProductImportResult {
  dryRun: boolean;
  created: number;
  updated: number;
  failed: number;
  rows: ProductImportRowResult[];
}
