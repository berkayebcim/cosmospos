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
