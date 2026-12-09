'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { KitchenTicketView } from '@cosmospos/types';
import { ORDER_SOURCE_LABELS } from '../../lib/menu-labels';

/**
 * Kitchen / bar production slip (80 mm thermal paper), one ticket per page. Printed
 * through the browser's print dialog to the station's printer; with a kiosk browser
 * set to print silently it goes straight to the printer.
 */
export function KitchenSlip({ tickets }: { tickets: KitchenTicketView[] }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(
    <div className="orb-print font-mono text-[13px] leading-snug text-black">
      {tickets.map((t) => (
        <section key={t.id} className="mx-auto max-w-[80mm] p-3 [break-after:page]">
          <p className="text-center text-base font-bold">
            {t.station.name.toLocaleUpperCase('tr-TR')}
          </p>
          <p className="mt-1 text-center text-2xl font-bold">#{t.orderNumber}</p>
          <p className="text-center text-base font-bold">
            {t.table ? `MASA ${t.table.number}` : (ORDER_SOURCE_LABELS[t.source] ?? 'Masasız')}
          </p>
          <p className="text-center">{new Date(t.placedAt).toLocaleString('tr-TR')}</p>
          <hr className="my-2 border-dashed border-black" />
          {t.items
            .filter((i) => i.status !== 'cancelled' && i.status !== 'rejected')
            .map((i) => (
              <div key={i.id} className="mb-1.5">
                <p className="text-[15px] font-bold">
                  {i.quantity} × {i.name}
                  {i.variantName ? ` (${i.variantName})` : ''}
                </p>
                {i.added.map((m) => (
                  <p key={`a-${m}`} className="pl-3">
                    + {m}
                  </p>
                ))}
                {i.removed.map((m) => (
                  <p key={`r-${m}`} className="pl-3 font-bold">
                    − {m.toLocaleUpperCase('tr-TR')} OLMASIN
                  </p>
                ))}
                {i.note ? <p className="pl-3 italic">Not: {i.note}</p> : null}
                {i.allergenNames.length ? (
                  <p className="pl-3 font-bold">ALERJEN: {i.allergenNames.join(', ')}</p>
                ) : null}
              </div>
            ))}
          {t.customerNote ? (
            <>
              <hr className="my-2 border-dashed border-black" />
              <p className="font-bold">Sipariş notu: {t.customerNote}</p>
            </>
          ) : null}
        </section>
      ))}
    </div>,
    document.body,
  );
}
