'use client';

import { ChefHat, CircleCheckBig } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { PublicDisplay, PublicDisplayOrder } from '@cosmospos/types';
import { apiBaseUrl } from '../../lib/api';
import { formatMoney } from '../../lib/money';

const ORDER_POLL_MS = 8_000;
const MENU_POLL_MS = 60_000;

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string; gone: boolean }
  | { kind: 'ready'; data: PublicDisplay; at: number };

/**
 * Full-screen salon display (TV / tablet). Keeps the last good data on screen when the
 * network drops, and says so, instead of going blank in front of guests.
 */
export function SalonDisplay({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [offline, setOffline] = useState(false);
  const [slide, setSlide] = useState(0);
  const [clock, setClock] = useState('');

  const load = useCallback(async () => {
    const base = apiBaseUrl();
    if (!base) {
      setState({ kind: 'error', message: 'Sunucuya ulaşılamıyor.', gone: false });
      return;
    }
    try {
      const res = await fetch(`${base}/public/displays/${encodeURIComponent(token)}`, {
        cache: 'no-store',
        headers: { accept: 'application/json' },
      });
      if (res.status === 404) {
        setState({
          kind: 'error',
          message: 'Bu ekran bağlantısı geçerli değil ya da kapatılmış.',
          gone: true,
        });
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as PublicDisplay;
      setOffline(false);
      setState({ kind: 'ready', data, at: Date.now() });
    } catch {
      setOffline(true);
      setState((s) =>
        s.kind === 'ready' ? s : { kind: 'error', message: 'Bağlantı kurulamadı.', gone: false },
      );
    }
  }, [token]);

  const mode = state.kind === 'ready' ? state.data.mode : null;
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), mode === 'menu_board' ? MENU_POLL_MS : ORDER_POLL_MS);
    return () => clearInterval(id);
  }, [load, mode]);

  useEffect(() => {
    const tick = () =>
      setClock(
        new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(new Date()),
      );
    tick();
    const id = setInterval(tick, 10_000);
    return () => clearInterval(id);
  }, []);

  const pages = state.kind === 'ready' ? state.data.categories.length : 0;
  const seconds = state.kind === 'ready' ? state.data.slideSeconds : 12;
  useEffect(() => {
    if (pages < 2) return;
    const id = setInterval(() => setSlide((s) => (s + 1) % pages), seconds * 1000);
    return () => clearInterval(id);
  }, [pages, seconds]);

  if (state.kind === 'loading') {
    return <Shell>{null}</Shell>;
  }
  if (state.kind === 'error') {
    return (
      <Shell>
        <div className="grid flex-1 place-items-center p-10 text-center">
          <p className="text-2xl text-slate-300">{state.message}</p>
        </div>
      </Shell>
    );
  }

  const d = state.data;
  return (
    <Shell>
      <header className="flex items-center justify-between gap-6 border-b border-white/10 px-10 py-6">
        <div>
          <div className="text-3xl font-semibold tracking-tight">{d.business}</div>
          <div className="text-lg text-slate-400">{d.branch}</div>
        </div>
        <div className="text-right">
          <div className="text-4xl font-semibold tabular-nums">{clock}</div>
          {offline ? (
            <div className="text-sm text-amber-300">Bağlantı yok — son bilgiler gösteriliyor</div>
          ) : null}
        </div>
      </header>

      {d.mode === 'order_status' ? (
        <main className="grid flex-1 grid-cols-1 gap-px bg-white/10 md:grid-cols-2">
          <Column
            title="Hazırlanıyor"
            icon={<ChefHat className="size-9" aria-hidden />}
            orders={d.preparing}
            tone="text-white/80"
          />
          <Column
            title="Hazır — teslim alabilirsiniz"
            icon={<CircleCheckBig className="size-9" aria-hidden />}
            orders={d.ready}
            tone="text-emerald-300"
            highlight
          />
        </main>
      ) : (
        <MenuBoard data={d} slide={pages ? slide % pages : 0} />
      )}

      {d.message ? (
        <footer className="border-t border-white/10 px-10 py-5 text-center text-2xl text-white/80">
          {d.message}
        </footer>
      ) : null}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-ink text-white" data-theme="dark">
      {children}
    </div>
  );
}

function Column({
  title,
  icon,
  orders,
  tone,
  highlight,
}: {
  title: string;
  icon: React.ReactNode;
  orders: PublicDisplayOrder[];
  tone: string;
  highlight?: boolean;
}) {
  return (
    <section className="flex flex-col bg-ink p-10" aria-label={title}>
      <h2 className={`mb-8 flex items-center gap-3 text-3xl font-semibold ${tone}`}>
        {icon}
        {title}
      </h2>
      {orders.length === 0 ? (
        <p className="text-xl text-slate-500">—</p>
      ) : (
        <ul className="flex flex-wrap content-start gap-4" aria-live="polite">
          {orders.map((o) => (
            <li
              key={o.number}
              className={`min-w-36 rounded-2xl px-6 py-4 text-center text-6xl font-bold tabular-nums ${
                highlight
                  ? 'bg-emerald-500/15 text-emerald-200 ring-2 ring-emerald-400/50'
                  : 'bg-white/5'
              }`}
            >
              {o.number}
              {o.channel === 'online' ? (
                <span className="mt-1 block text-sm font-medium text-slate-400">Online</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MenuBoard({ data, slide }: { data: PublicDisplay; slide: number }) {
  const cat = data.categories[slide];
  const base = apiBaseUrl();
  if (!cat) {
    return (
      <main className="grid flex-1 place-items-center text-2xl text-slate-400">
        Gösterilecek ürün yok.
      </main>
    );
  }
  return (
    <main className="flex flex-1 flex-col px-10 py-8">
      <div className="mb-6 flex items-baseline justify-between gap-4">
        <h2 className="text-5xl font-semibold">{cat.name}</h2>
        {data.categories.length > 1 ? (
          <div className="flex gap-2" aria-hidden>
            {data.categories.map((c, i) => (
              <span
                key={c.id}
                className={`h-2 w-8 rounded-full ${i === slide ? 'bg-[var(--orb-brand)]' : 'bg-white/20'}`}
              />
            ))}
          </div>
        ) : null}
      </div>
      <ul className="grid flex-1 content-start gap-5 md:grid-cols-2 xl:grid-cols-3">
        {cat.items.map((p) => (
          <li
            key={p.id}
            className={`flex gap-4 rounded-2xl bg-white/5 p-4 ${p.soldOut ? 'opacity-50' : ''}`}
          >
            {p.imageUrl && base ? (
              <img
                src={`${base}${p.imageUrl}`}
                alt=""
                className="size-28 shrink-0 rounded-xl object-cover"
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <div className="text-2xl font-semibold leading-tight">{p.name}</div>
              {p.description ? (
                <div className="mt-1 line-clamp-2 text-base text-slate-400">{p.description}</div>
              ) : null}
              <div className="mt-2 flex flex-wrap items-baseline gap-3">
                <span className="text-3xl font-bold text-[var(--orb-brand)] tabular-nums">
                  {formatMoney(p.priceMinor, data.currency)}
                </span>
                {p.listPriceMinor !== null ? (
                  <s className="text-xl text-slate-500 tabular-nums">
                    {formatMoney(p.listPriceMinor, data.currency)}
                  </s>
                ) : null}
                {p.campaign ? (
                  <span className="rounded-full bg-emerald-400/15 px-3 py-1 text-sm text-emerald-200">
                    {p.campaign}
                  </span>
                ) : null}
                {p.soldOut ? <span className="text-base text-rose-300">Tükendi</span> : null}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
