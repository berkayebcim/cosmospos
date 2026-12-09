'use client';

import { UserRound, X } from 'lucide-react';
import { useState } from 'react';
import type { CheckDetail, CustomerView, Paginated } from '@cosmospos/types';
import { api } from '../../lib/auth-client';
import { formatMoney } from '../../lib/money';
import { errorMessage, qs, useApi } from '../../lib/use-api';
import { useSession } from '../session/session-provider';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { SearchInput } from '../ui/data';
import { LoadingRows } from '../ui/layout';
import { IconButton, Modal, useToast } from '../ui/overlay';

/** Links the check to a customer card, so returning guests are recognised at the till. */
export function CheckCustomer({
  check,
  canLink,
  onChange,
}: {
  check: CheckDetail;
  canLink: boolean;
  onChange: (next: CheckDetail) => void;
}) {
  const { can } = useSession();
  const toast = useToast();
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const term = search.trim();
  const found = useApi<Paginated<CustomerView>>(
    picking && term.length >= 2 ? `/customers${qs({ search: term, pageSize: 10 })}` : null,
  );

  const link = async (customerId: string | null) => {
    setBusy(true);
    try {
      onChange(
        await api<CheckDetail>(`/checks/${check.id}/customer`, {
          method: 'POST',
          body: { customerId },
        }),
      );
      toast.success(customerId ? 'Müşteri adisyona bağlandı.' : 'Müşteri adisyondan çıkarıldı.');
      setPicking(false);
      setSearch('');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const c = check.customer;
  const allowed = canLink && can('customer.view');
  if (!c && !allowed) return null;

  return (
    <>
      {c ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card border border-border bg-surface-muted px-4 py-3 text-sm">
          <UserRound className="size-4 text-muted" aria-hidden />
          <span className="font-medium">{c.fullName ?? c.phone ?? 'İsimsiz müşteri'}</span>
          <Badge tone={c.visits > 1 ? 'success' : 'info'}>
            {c.visits > 1 ? `${c.visits}. ziyaret` : 'İlk ziyaret'}
          </Badge>
          <span className="text-muted">Toplam sipariş {formatMoney(c.spentMinor)}</span>
          {allowed ? (
            <IconButton
              label="Müşteriyi adisyondan çıkar"
              className="ml-auto"
              disabled={busy}
              onClick={() => void link(null)}
            >
              <X className="size-4" aria-hidden />
            </IconButton>
          ) : null}
        </div>
      ) : (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setPicking(true)}
          icon={<UserRound className="size-4" aria-hidden />}
        >
          Müşteri bağla
        </Button>
      )}
      <Modal
        open={picking}
        onClose={() => setPicking(false)}
        title="Müşteri bağla"
        description="Kayıtlı müşteriyi ad, telefon veya e-posta ile bulun."
      >
        <div className="space-y-3">
          <SearchInput
            value={search}
            onChange={setSearch}
            label="Müşteri ara"
            placeholder="Ad, telefon veya e-posta"
          />
          {term.length < 2 ? (
            <p className="text-sm text-muted">Aramak için en az 2 karakter yazın.</p>
          ) : found.error ? (
            <p className="text-sm text-danger">{found.error.message}</p>
          ) : !found.data ? (
            <LoadingRows rows={3} />
          ) : found.data.items.length === 0 ? (
            <p className="text-sm text-muted">
              Eşleşen müşteri yok. Yeni kart Müşteriler ekranından eklenir.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-card border border-border">
              {found.data.items.map((x) => (
                <li key={x.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void link(x.id)}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-surface-muted"
                  >
                    <span className="font-medium">{x.fullName ?? 'İsimsiz müşteri'}</span>
                    <span className="text-muted">{x.phone ?? x.email ?? ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Modal>
    </>
  );
}
