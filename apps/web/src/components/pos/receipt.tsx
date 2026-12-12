'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CheckDetail } from '@cosmospos/types';
import { PAYMENT_METHOD_LABELS } from '../../lib/menu-labels';
import { formatMoney, formatPercentBps } from '../../lib/money';

/** Prints only the slip: the body gets a marker class while the print dialog is open. */
export function printSlip() {
  document.body.classList.add('orb-printing');
  const done = () => {
    document.body.classList.remove('orb-printing');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}

/**
 * Check slip (adisyon fişi) for the guest. This is not a fiscal receipt:
 * e-Arşiv / ÖKC integration is pending, so the slip says so explicitly.
 */
export function Receipt({ check }: { check: CheckDetail }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  const m = (v: number) => formatMoney(v, check.currency);
  // Online payments that were started but never completed are not money received.
  const taken = check.payments.filter((p) =>
    ['succeeded', 'partially_refunded', 'refunded'].includes(p.status),
  );
  return createPortal(
    <div className="orb-print p-6 font-mono text-[12px] leading-snug text-black">
      <div className="mx-auto max-w-[80mm]">
        <p className="text-center text-sm font-bold">{check.restaurant.name}</p>
        <p className="text-center">{check.branch.name}</p>
        <p className="mt-2 text-center">
          Adisyon #{check.checkNumber}
          {check.table ? ` · Masa ${check.table.number}` : ''}
        </p>
        <p className="text-center">{new Date().toLocaleString('tr-TR')}</p>
        <hr className="my-2 border-dashed border-black" />
        {check.lines
          .filter((l) => !l.isVoided)
          .map((l) => (
            <div key={l.id} className="flex justify-between gap-2">
              <span>
                {l.quantity}× {l.name}
                {l.added.length ? ` (+${l.added.join(', ')})` : ''}
              </span>
              <span className="shrink-0">{m(l.amountMinor)}</span>
            </div>
          ))}
        <hr className="my-2 border-dashed border-black" />
        <div className="flex justify-between">
          <span>Ara toplam</span>
          <span>{m(check.subtotalMinor)}</span>
        </div>
        {check.discountMinor > 0 ? (
          <div className="flex justify-between">
            <span>İndirim</span>
            <span>−{m(check.discountMinor)}</span>
          </div>
        ) : null}
        <div className="flex justify-between text-sm font-bold">
          <span>TOPLAM</span>
          <span>{m(check.totalMinor)}</span>
        </div>
        {check.taxes.map((t) => (
          <div key={t.rateBps} className="flex justify-between">
            <span>
              KDV {formatPercentBps(t.rateBps)} (matrah {m(t.baseMinor)})
            </span>
            <span>{m(t.taxMinor)}</span>
          </div>
        ))}
        {taken.length ? <hr className="my-2 border-dashed border-black" /> : null}
        {taken.map((p) => (
          <div key={p.id} className="flex justify-between">
            <span>{PAYMENT_METHOD_LABELS[p.method]}</span>
            <span>{m(p.amountMinor)}</span>
          </div>
        ))}
        {check.remainingMinor > 0 ? (
          <div className="flex justify-between font-bold">
            <span>Kalan</span>
            <span>{m(check.remainingMinor)}</span>
          </div>
        ) : null}
        <hr className="my-2 border-dashed border-black" />
        <p className="text-center">Bu belge bilgi amaçlıdır, mali değeri yoktur.</p>
        <p className="text-center">Afiyet olsun.</p>
      </div>
    </div>,
    document.body,
  );
}
