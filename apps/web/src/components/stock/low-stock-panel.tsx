'use client';

import { AlertTriangle, ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { BranchStock } from '@cosmospos/types';
import { formatQty } from '../../lib/stock';
import { useApi } from '../../lib/use-api';

/**
 * Kitchen-side warning: items of this branch that are out or at/below their
 * minimum, so the cook sees missing stock without leaving the board.
 */
export function LowStockPanel({ branchId }: { branchId: string }) {
  const [open, setOpen] = useState(false);
  const stock = useApi<BranchStock>(`/branches/${branchId}/stock`);
  const { reload } = stock;
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 60_000);
    return () => clearInterval(id);
  }, [reload]);

  const rows = (stock.data?.rows ?? [])
    .filter((r) => r.level !== 'ok')
    .sort((a, b) =>
      a.level === b.level ? a.name.localeCompare(b.name, 'tr') : a.level === 'out' ? -1 : 1,
    );
  if (rows.length === 0) return null;
  const out = rows.filter((r) => r.level === 'out').length;

  return (
    <section
      className={`mb-4 rounded-xl border px-4 py-3 ${out ? 'border-danger/40 bg-danger/10' : 'border-warning/40 bg-warning/10'}`}
      aria-label="Eksik stok"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-2 text-left text-sm font-semibold"
      >
        <AlertTriangle
          className={`size-5 shrink-0 ${out ? 'text-danger' : 'text-warning'}`}
          aria-hidden
        />
        <span className="flex-1">
          Eksik stok: {out ? `${out} kalem tükendi` : ''}
          {out && rows.length - out ? ', ' : ''}
          {rows.length - out ? `${rows.length - out} kalem azaldı` : ''}
        </span>
        <ChevronDown className={`size-4 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open ? (
        <div className="mt-3">
          <ul className="flex flex-wrap gap-2">
            {rows.map((r) => (
              <li
                key={r.inventoryItemId}
                className={`rounded-full px-3 py-1 text-sm font-medium ${r.level === 'out' ? 'bg-danger text-white' : 'bg-warning/20'}`}
              >
                {r.name} · {formatQty(r.quantity, r.unit)}
              </li>
            ))}
          </ul>
          <Link
            href="/app/stock"
            className="mt-3 inline-block text-sm font-medium text-primary hover:underline"
          >
            Stok sayfasına git
          </Link>
        </div>
      ) : null}
    </section>
  );
}
