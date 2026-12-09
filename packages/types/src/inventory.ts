export type StockUnit = 'g' | 'kg' | 'ml' | 'l' | 'piece';
export type StockMovementType =
  | 'purchase_in'
  | 'sale_out'
  | 'sale_reversal'
  | 'waste'
  | 'count_adjustment'
  | 'transfer_in'
  | 'transfer_out'
  | 'manual_adjustment';
export type StockLevel = 'ok' | 'low' | 'out';

export interface SupplierView {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  taxNumber: string | null;
  notes: string | null;
  isActive: boolean;
  itemCount: number;
}

export interface InventoryItemView {
  id: string;
  name: string;
  sku: string | null;
  unit: StockUnit;
  unitCostMinor: number;
  supplier: { id: string; name: string } | null;
  isActive: boolean;
  /** Products whose recipe uses this item. */
  recipeCount: number;
  /** Per 100 g / 100 ml (per piece for unit = piece); null when never entered. */
  nutrition: NutrientValues | null;
  allergens: { code: string; presence: 'contains' | 'may_contain' }[];
}

export interface NutrientValues {
  energyKcal: number | null;
  proteinG: number | null;
  carbohydrateG: number | null;
  fatG: number | null;
  saturatedFatG: number | null;
  sugarG: number | null;
  fiberG: number | null;
  saltG: number | null;
}

/** Nutrition and allergens of one serving, computed from the product's recipe. */
export interface RecipeNutritionView {
  recipeFound: boolean;
  /** A value is null when any recipe item lacks it (unknown, not zero). */
  nutrition: NutrientValues;
  allergens: { code: string; name: string; presence: 'contains' | 'may_contain' }[];
  /** Recipe items with no nutrition data at all. */
  missing: string[];
  /** Serving weight in grams (ml counted as g); null when a piece item is used. */
  weightG: number | null;
  costMinor: number;
}

export type SupplierTransactionType = 'invoice' | 'payment';

export interface SupplierTransactionView {
  id: string;
  type: SupplierTransactionType;
  amountMinor: number;
  occurredOn: string;
  dueOn: string | null;
  method: string | null;
  branch: { id: string; name: string } | null;
  reference: string | null;
  description: string;
  createdBy: string | null;
  createdAt: string;
  voided: { at: string; reason: string } | null;
  /** Running balance after this row (voided rows excluded). */
  balanceMinor: number | null;
}

export interface SupplierLedger {
  supplier: { id: string; name: string };
  invoicedMinor: number;
  paidMinor: number;
  /** Positive = we owe the supplier. */
  balanceMinor: number;
  overdueMinor: number;
  transactions: SupplierTransactionView[];
}

export interface SupplierBalanceRow {
  supplierId: string;
  name: string;
  balanceMinor: number;
  overdueMinor: number;
  lastTransactionOn: string | null;
}

export interface BranchStockRow {
  inventoryItemId: string;
  name: string;
  sku: string | null;
  unit: StockUnit;
  unitCostMinor: number;
  supplier: string | null;
  quantity: number;
  minimumQuantity: number;
  level: StockLevel;
  /** quantity × unit cost (never negative). */
  valueMinor: number;
  lastMovementAt: string | null;
}

export interface BranchStock {
  rows: BranchStockRow[];
  totals: { items: number; low: number; out: number; valueMinor: number };
  deduction: 'on_accept' | 'on_ready' | 'on_payment' | 'manual';
}

export interface StockMovementView {
  id: string;
  type: StockMovementType;
  inventoryItem: { id: string; name: string; unit: StockUnit };
  quantity: number;
  unitCostMinor: number | null;
  note: string | null;
  order: { id: string; orderNumber: number; productName: string } | null;
  /** For transfers: the other branch. */
  counterpartBranch: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface RecipeOverviewRow {
  productId: string;
  name: string;
  category: string;
  variants: { id: string; name: string }[];
  /** variantId null = generic recipe. */
  recipes: { variantId: string | null; itemCount: number; costMinor: number }[];
  priceMinor: number;
}

export interface RecipeDetail {
  product: { id: string; name: string; priceMinor: number };
  variants: { id: string; name: string; priceMinor: number }[];
  recipes: {
    variantId: string | null;
    note: string | null;
    items: {
      inventoryItemId: string;
      name: string;
      unit: StockUnit;
      quantity: number;
      costMinor: number;
    }[];
    costMinor: number;
  }[];
  modifiers: {
    id: string;
    group: string;
    name: string;
    inventoryItemId: string | null;
    inventoryQuantity: number | null;
  }[];
}
