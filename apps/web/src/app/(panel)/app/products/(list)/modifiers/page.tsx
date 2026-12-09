'use client';

import { ListPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ModifierGroupView } from '@cosmospos/types';
import { ModifierGroupDrawer } from '../../../../../../components/menu/modifier-group-drawer';
import { useSession } from '../../../../../../components/session/session-provider';
import { Badge, StatusPill } from '../../../../../../components/ui/badge';
import { Button } from '../../../../../../components/ui/button';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
} from '../../../../../../components/ui/layout';
import { ConfirmDialog, IconButton, useToast } from '../../../../../../components/ui/overlay';
import { api } from '../../../../../../lib/auth-client';
import { selectionRule } from '../../../../../../lib/menu-labels';
import { formatMoney } from '../../../../../../lib/money';
import { errorMessage, useApi } from '../../../../../../lib/use-api';

export default function ModifierGroupsPage() {
  const { can } = useSession();
  const toast = useToast();
  const list = useApi<ModifierGroupView[]>(can('menu.view') ? '/modifier-groups' : null);
  const [editing, setEditing] = useState<ModifierGroupView | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ModifierGroupView | null>(null);
  const [busy, setBusy] = useState(false);
  const manage = can('product.edit', null);
  if (!can('menu.view')) return <ForbiddenState />;

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/modifier-groups/${deleting.id}`, { method: 'DELETE' });
      toast.success(`"${deleting.name}" kaldırıldı.`);
      setDeleting(null);
      await list.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-card-lg border border-border bg-surface shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
        <p className="max-w-xl text-sm text-muted">
          Ekstralar (ör. ek peynir) ve seçimler (ör. pişirme derecesi). Bir grubu birden çok ürüne
          bağlayabilirsiniz.
        </p>
        {manage ? (
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
            Grup ekle
          </Button>
        ) : null}
      </div>
      {list.error ? (
        <ErrorState message={list.error.message} onRetry={list.reload} />
      ) : !list.data ? (
        <div className="px-6 py-4">
          <LoadingRows />
        </div>
      ) : list.data.length === 0 ? (
        <EmptyState
          icon={ListPlus}
          title="Henüz ekstra grubu yok"
          description='Ör. "Burger ekstraları" (kaşar +25 ₺, jalapeno +15 ₺) ya da "Pişirme derecesi" (az, orta, iyi).'
          action={
            manage ? (
              <Button
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => setEditing('new')}
              >
                İlk grubu ekle
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="divide-y divide-border">
          {list.data.map((g) => (
            <li
              key={g.id}
              className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:px-6"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold">{g.name}</h2>
                  <Badge tone={g.kind === 'choice' ? 'info' : 'primary'}>
                    {g.kind === 'choice' ? 'Seçim' : 'Ekstra'}
                  </Badge>
                  {!g.isActive ? <StatusPill status="inactive" label="Pasif" /> : null}
                </div>
                <p className="text-xs text-muted">
                  {selectionRule(g)} · {g.productCount} üründe kullanılıyor
                </p>
                <ul className="flex flex-wrap gap-1.5">
                  {g.modifiers
                    .filter((m) => m.isActive)
                    .map((m) => (
                      <li
                        key={m.id}
                        className="rounded-full border border-border bg-surface-muted px-2.5 py-1 text-xs"
                      >
                        {m.name}
                        {m.priceDeltaMinor > 0 ? (
                          <span className="text-muted"> +{formatMoney(m.priceDeltaMinor)}</span>
                        ) : null}
                      </li>
                    ))}
                </ul>
              </div>
              {manage ? (
                <div className="flex shrink-0 gap-0.5">
                  <IconButton label={`${g.name} düzenle`} onClick={() => setEditing(g)}>
                    <Pencil className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton label={`${g.name} sil`} onClick={() => setDeleting(g)}>
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <ModifierGroupDrawer
          group={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            setEditing(null);
            toast.success(msg);
            await list.reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void remove()}
        title="Ekstra grubu silinsin mi?"
        description={
          deleting
            ? deleting.productCount > 0
              ? `"${deleting.name}" ${deleting.productCount} üründe kullanılıyor; önce ürünlerden kaldırmanız gerekir.`
              : `"${deleting.name}" kaldırılacak. Daha önce siparişlerde kullanıldıysa geçmiş korunur ve grup pasife alınır.`
            : undefined
        }
        confirmLabel="Sil"
        tone="danger"
        loading={busy}
      />
    </div>
  );
}
