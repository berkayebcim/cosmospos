export type ExpenseCategory =
  | 'rent'
  | 'utilities'
  | 'salary'
  | 'supplies'
  | 'marketing'
  | 'maintenance'
  | 'tax'
  | 'fees'
  | 'other';

export interface ExpenseView {
  id: string;
  branch: { id: string; name: string } | null;
  category: ExpenseCategory;
  description: string;
  amountMinor: number;
  incurredOn: string;
  supplier: { id: string; name: string } | null;
  reference: string | null;
  createdBy: string | null;
  createdAt: string;
  voided: { at: string; by: string | null; reason: string } | null;
}

export interface ExpenseList {
  items: ExpenseView[];
  totalMinor: number;
  byCategory: { category: ExpenseCategory; amountMinor: number }[];
}

export interface ReportBucket {
  /** Bucket start, YYYY-MM-DD (business time zone). */
  start: string;
  incomeMinor: number;
  purchaseMinor: number;
  expenseMinor: number;
  profitMinor: number;
  orders: number;
}

export interface FinancialReport {
  range: { from: string; to: string; timezone: string; granularity: 'day' | 'week' | 'month' };
  /** Collected payments minus refunds (KDV included, tips excluded). */
  income: {
    grossMinor: number;
    refundMinor: number;
    netMinor: number;
    tipMinor: number;
    taxMinor: number;
    discountMinor: number;
  };
  expenses: {
    /** Stock deliveries (purchase_in × unit cost). */
    purchaseMinor: number;
    /** Recorded operating expenses (not voided). */
    operatingMinor: number;
    byCategory: { category: ExpenseCategory; amountMinor: number }[];
    /** Cost of waste movements (informational, already paid as purchases). */
    wasteMinor: number;
  };
  /** Net income − purchases − operating expenses (cash basis). */
  profitMinor: number;
  /** Recipe cost of what was sold (sales − reversals). */
  foodCostMinor: number;
  orders: { count: number; cancelled: number; averageTicketMinor: number };
  series: ReportBucket[];
  byMethod: { method: string; amountMinor: number; count: number }[];
  bySource: { source: string; orders: number; amountMinor: number }[];
  topProducts: { name: string; quantity: number; amountMinor: number }[];
  /** Orders entered and table deliveries served, per staff member. */
  byStaff: {
    userId: string;
    name: string;
    orders: number;
    amountMinor: number;
    averageMinor: number;
    served: number;
    /** Average ready → served time; null when nothing was served. */
    avgServeSeconds: number | null;
  }[];
  byHour: { hour: number; orders: number }[];
}
