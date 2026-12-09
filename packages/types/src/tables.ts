import type { TableStatus } from './enums';
export type TableShape = 'square' | 'round' | 'rectangle';
import type { AllergenPresence, MediaRef, StockStatus } from './menu';

export interface DiningAreaView {
  id: string;
  branchId: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  tableCount: number;
}

export interface TableView {
  id: string;
  branchId: string;
  areaId: string | null;
  number: number;
  name: string | null;
  capacity: number;
  status: TableStatus;
  isActive: boolean;
  posX: number;
  posY: number;
  width: number;
  height: number;
  shape: TableShape;
  qr: { id: string; token: string; url: string; createdAt: string } | null;
}

export interface FloorPlan {
  branch: { id: string; name: string };
  areas: DiningAreaView[];
  tables: TableView[];
}

// --- Public QR menu (no login) ----------------------------------------------------------

export interface PublicModifier {
  id: string;
  name: string;
  priceDeltaMinor: number;
}

export interface PublicModifierGroup {
  id: string;
  name: string;
  kind: 'add_on' | 'choice';
  minSelect: number;
  maxSelect: number | null;
  modifiers: PublicModifier[];
}

export interface PublicProduct {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  /** Effective price at this branch now (override or base, campaign applied). */
  priceMinor: number;
  /** Running campaign that lowered the price (list price before the campaign). */
  campaign: { name: string; listPriceMinor: number } | null;
  image: MediaRef | null;
  weightGrams: number | null;
  portionLabel: string | null;
  servingSize: string | null;
  ingredientsText: string | null;
  prepTimeMinutes: number | null;
  /** Out of stock products are listed but cannot be ordered. */
  stockStatus: StockStatus;
  variants: {
    id: string;
    name: string;
    priceMinor: number;
    /** Price before a running campaign; null when no campaign applies. */
    listPriceMinor: number | null;
    weightGrams: number | null;
    isDefault: boolean;
  }[];
  modifierGroups: PublicModifierGroup[];
  allergens: { code: string; name: string; presence: AllergenPresence }[];
  ingredients: { id: string; name: string; isRemovable: boolean }[];
  nutrition: {
    basis: 'per_serving' | 'per_100g';
    energyKcal: number | null;
    proteinG: number | null;
    carbohydrateG: number | null;
    sugarG: number | null;
    fatG: number | null;
    saturatedFatG: number | null;
    fiberG: number | null;
    saltG: number | null;
  } | null;
}

export interface PublicMenu {
  restaurant: { name: string; logo: MediaRef | null };
  branch: { id: string; name: string; currency: string; isOpenNow: boolean | null };
  table: { id: string; number: number; name: string | null };
  /** False when the table or branch is not taking QR orders. */
  orderingEnabled: boolean;
  categories: {
    id: string;
    parentId: string | null;
    name: string;
    description: string | null;
    image: MediaRef | null;
  }[];
  products: PublicProduct[];
}
