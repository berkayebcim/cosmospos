'use client';

import { Check, Minus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PlanView } from '@cosmospos/types';
import { apiBaseUrl } from '../../lib/api';
import { LIMIT_LABELS, MODULE_LABELS } from '../../lib/billing';
import { formatMoney } from '../../lib/money';
import { Skeleton } from '../ui/layout';

/** Live plan catalogue (prices and limits come from the platform's plan settings). */
export function PlansSection() {
  const [plans, setPlans] = useState<PlanView[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const base = apiBaseUrl();
    if (!base) {
      setFailed(true);
      return;
    }
    fetch(`${base}/public/plans`, { headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? (r.json() as Promise<PlanView[]>) : Promise.reject(new Error())))
      .then(setPlans)
      .catch(() => setFailed(true));
  }, []);

  if (failed) {
    return (
      <p className="mt-8 rounded-card-lg border border-border bg-surface p-6 text-muted">
        Paket bilgileri şu an yüklenemedi. Güncel paketler için demo talebi bırakabilirsiniz.
      </p>
    );
  }
  if (!plans) {
    return (
      <div className="mt-10 grid gap-4 md:grid-cols-3" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-80 rounded-card-lg" />
        ))}
      </div>
    );
  }
  return (
    <div className="mt-10 grid gap-4 md:grid-cols-3">
      {plans.map((p) => {
        const order = Object.keys(MODULE_LABELS);
        const modules = p.features
          .filter((f) => f.key in MODULE_LABELS)
          .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
        const limits = p.features.filter((f) => f.key in LIMIT_LABELS && f.enabled);
        return (
          <article
            key={p.id}
            className="flex flex-col rounded-card-lg border border-border bg-surface p-6"
          >
            <h3 className="text-lg font-semibold">{p.name}</h3>
            {p.description ? <p className="mt-1 text-sm text-muted">{p.description}</p> : null}
            <p className="mt-4">
              {p.priceMonthlyMinor > 0 ? (
                <>
                  <span className="text-3xl font-semibold tabular-nums">
                    {formatMoney(p.priceMonthlyMinor, p.currency)}
                  </span>
                  <span className="text-sm text-muted"> / ay</span>
                </>
              ) : (
                <span className="text-xl font-semibold">Fiyat için iletişime geçin</span>
              )}
            </p>
            {p.trialDays > 0 ? (
              <p className="mt-1 text-sm text-muted">{p.trialDays} gün ücretsiz deneme</p>
            ) : null}
            <ul className="mt-5 space-y-2 text-sm">
              {limits.map((f) => (
                <li key={f.key} className="flex justify-between gap-2">
                  <span className="text-muted">{LIMIT_LABELS[f.key]}</span>
                  <span className="font-medium tabular-nums">{f.limitValue ?? 'Sınırsız'}</span>
                </li>
              ))}
            </ul>
            <ul className="mt-4 flex-1 space-y-2 border-t border-border pt-4 text-sm">
              {modules.map((f) => (
                <li
                  key={f.key}
                  className={`flex items-center gap-2 ${f.enabled ? '' : 'text-muted'}`}
                >
                  {f.enabled ? (
                    <Check className="size-4 text-primary" aria-label="Dahil" />
                  ) : (
                    <Minus className="size-4" aria-label="Dahil değil" />
                  )}
                  {MODULE_LABELS[f.key]}
                </li>
              ))}
            </ul>
            <a
              href="#demo"
              className="mt-6 inline-flex h-11 items-center justify-center rounded-lg border border-border font-medium transition hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Demo talep et
            </a>
          </article>
        );
      })}
    </div>
  );
}
