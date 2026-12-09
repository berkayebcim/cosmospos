export interface LedgerEntry {
  type: 'invoice' | 'payment';
  amountMinor: number;
  occurredOn: string; // YYYY-MM-DD
  dueOn: string | null;
}

/**
 * Balance and overdue debt of a supplier account. Payments settle the oldest
 * invoices first (by due date, then invoice date); what remains unpaid on
 * invoices whose due date has passed is overdue.
 */
export function ledgerTotals(entries: LedgerEntry[], today: string) {
  const invoices = entries
    .filter((e) => e.type === 'invoice')
    .map((e) => ({ due: e.dueOn ?? e.occurredOn, amount: e.amountMinor, date: e.occurredOn }))
    .sort((a, b) => a.due.localeCompare(b.due) || a.date.localeCompare(b.date));
  const invoiced = invoices.reduce((s, i) => s + i.amount, 0);
  const paid = entries.filter((e) => e.type === 'payment').reduce((s, e) => s + e.amountMinor, 0);
  let credit = paid;
  let overdue = 0;
  for (const inv of invoices) {
    const covered = Math.min(credit, inv.amount);
    credit -= covered;
    if (inv.due < today) overdue += inv.amount - covered;
  }
  return {
    invoicedMinor: invoiced,
    paidMinor: paid,
    balanceMinor: invoiced - paid,
    overdueMinor: overdue,
  };
}
