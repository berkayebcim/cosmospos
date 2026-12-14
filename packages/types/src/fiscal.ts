export type FiscalConnection = 'gmp3' | 'tsm';
export type FiscalReceiptStatus = 'queued' | 'sending' | 'printed' | 'failed' | 'unknown';

export interface FiscalBrandView {
  key: string;
  name: string;
  examples: string;
  /** Only brands tested on a real device are ready; the rest are planned. */
  ready: boolean;
}

export interface FiscalDeviceView {
  id: string;
  branch: { id: string; name: string };
  name: string;
  brand: string;
  model: string | null;
  serialNo: string;
  connection: FiscalConnection;
  departments: Record<string, number>;
  isActive: boolean;
  bridge: {
    paired: boolean;
    hint: string | null;
    version: string | null;
    lastSeenAt: string | null;
    /** The bridge reported in recently. */
    online: boolean;
  };
  createdAt: string;
}

export interface FiscalSettingsView {
  brands: FiscalBrandView[];
  devices: FiscalDeviceView[];
}

/** Shown once; only its hash is stored. */
export interface FiscalBridgeTokenIssued {
  token: string;
  hint: string;
}

export interface FiscalBasketLine {
  name: string;
  quantity: number;
  unitPriceMinor: number;
  amountMinor: number;
  taxRateBps: number;
  department: number;
}

export interface FiscalBasketPayment {
  type: 'cash' | 'card' | 'other';
  amountMinor: number;
}

/** Exactly what a bridge prints: lines − discount = total = payments. Tax-inclusive. */
export interface FiscalBasket {
  version: 1;
  currency: string;
  checkNumber: number;
  lines: FiscalBasketLine[];
  discountMinor: number;
  totalMinor: number;
  payments: FiscalBasketPayment[];
}

export interface FiscalReceiptView {
  id: string;
  checkId: string;
  device: { id: string; name: string };
  status: FiscalReceiptStatus;
  totalMinor: number;
  attempts: number;
  fiscalNo: string | null;
  zNo: string | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

/** What the till needs to offer printing a check on a cash register. */
export interface CheckFiscalView {
  devices: { id: string; name: string; online: boolean; ready: boolean }[];
  receipts: FiscalReceiptView[];
}

export interface FiscalBridgeJob {
  id: string;
  device: { serialNo: string; brand: string; model: string | null; connection: FiscalConnection };
  basket: FiscalBasket;
}
