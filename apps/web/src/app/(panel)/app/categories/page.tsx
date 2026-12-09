'use client';

import { ArrowDown, ArrowUp, FolderTree, ImageIcon, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CategoryView } from '@cosmospos/types';
import { useSession } from '../../../../components/session/session-provider';
import { StatusPill } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { ConfirmDialog, IconButton, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { mediaSrc } from '../../../../lib/media';
import { errorMessage, useApi } from '../../../../lib/use-api';
import { CategoryDrawer } from './category-drawer';

export default function CategoriesPage() {
  const { can } = useSession();
  const toast = useToast();
  const list = useApi<CategoryView[]>(can('menu.view') ? '/categories' : null);
  const [editing, setEditing] = useState<CategoryView | 'new' | null>(null);
  const [deleting, setDeleting] = useState<CategoryView | null>(null);
  const [busy, setBusy] = useState(false);
  const manage = can('category.edit', null);

  const tree = useMemo(() => {
    const all = list.data ?? [];
    const top = all.filter((c) => !c.parentId);
    return top.map((c) => ({ ...c, children: all.filter((s) => s.parentId === c.id) }));
  }, [list.data]);

  if (!can('menu.view')) return <ForbiddenState />;

  /** Moves a category one step within its own level and saves the full order. */
  async function move(siblings: CategoryView[], index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= siblings.length) return;
    const ids = siblings.map((s) => s.id);
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    setBusy(true);
    try {
      await api('/categories/reorder', { method: 'POST', body: { ids } });
      await list.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/categories/${deleting.id}`, { method: 'DELETE' });
      toast.success(`"${deleting.name}" silindi.`);
      setDeleting(null);
      await list.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const row = (c: CategoryView, siblings: CategoryView[], index: number, nested: boolean) => {
    const src = mediaSrc(c.image);
    return (
      <li
        key={c.id}
        className={`flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0 sm:px-6 ${nested ? 'bg-surface-muted/40 pl-10 sm:pl-14' : ''}`}
      >
        <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-surface-muted">
          {src ? (
            <img src={src} alt="" className="size-full object-cover" loading="lazy" />
          ) : (
            <ImageIcon className="size-4 text-muted" aria-hidden />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{c.name}</p>
          <p className="truncate text-xs text-muted">
            {c.productCount} ürün
            {c.description ? ` · ${c.description}` : ''}
          </p>
        </div>
        {!c.isActive ? <StatusPill status="inactive" label="Gizli" /> : null}
        {manage ? (
          <div className="flex shrink-0 items-center gap-0.5">
            <IconButton
              label={`${c.name} yukarı taşı`}
              onClick={() => void move(siblings, index, -1)}
              className={index === 0 || busy ? 'pointer-events-none opacity-30' : ''}
            >
              <ArrowUp className="size-4" aria-hidden />
            </IconButton>
            <IconButton
              label={`${c.name} aşağı taşı`}
              onClick={() => void move(siblings, index, 1)}
              className={
                index === siblings.length - 1 || busy ? 'pointer-events-none opacity-30' : ''
              }
            >
              <ArrowDown className="size-4" aria-hidden />
            </IconButton>
            <IconButton label={`${c.name} düzenle`} onClick={() => setEditing(c)}>
              <Pencil className="size-4" aria-hidden />
            </IconButton>
            <IconButton label={`${c.name} sil`} onClick={() => setDeleting(c)}>
              <Trash2 className="size-4" aria-hidden />
            </IconButton>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <>
      <PageHeader
        title="Kategoriler"
        description="Menünün bölümleri. En fazla iki seviye: kategori ve alt kategori. Sıralama QR menüde ve POS'ta aynen kullanılır."
        actions={
          manage ? (
            <Button
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => setEditing('new')}
            >
              Kategori ekle
            </Button>
          ) : null
        }
      />
      <div className="rounded-card-lg border border-border bg-surface shadow-card">
        {list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="px-6 py-4">
            <LoadingRows />
          </div>
        ) : tree.length === 0 ? (
          <EmptyState
            icon={FolderTree}
            title="Henüz kategori yok"
            description="Ürün eklemeden önce en az bir kategori oluşturun (ör. Başlangıçlar, Ana Yemekler, İçecekler)."
            action={
              manage ? (
                <Button
                  icon={<Plus className="size-4" aria-hidden />}
                  onClick={() => setEditing('new')}
                >
                  İlk kategoriyi ekle
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul aria-label="Kategoriler">
            {tree.map((c, i) => (
              <li key={c.id} className="border-b border-border last:border-b-0">
                <ul>
                  {row(c, tree, i, false)}
                  {c.children.map((s, j) => row(s, c.children, j, true))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>

      {editing ? (
        <CategoryDrawer
          category={editing === 'new' ? null : editing}
          parents={tree.filter((c) => editing === 'new' || c.id !== editing.id)}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            if (msg) toast.success(msg);
            await list.reload();
          }}
          onDone={() => setEditing(null)}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void remove()}
        title="Kategori silinsin mi?"
        description={
          deleting
            ? `"${deleting.name}" menüden kaldırılacak. İçinde ürün veya alt kategori varsa önce onları taşımanız gerekir.`
            : undefined
        }
        confirmLabel="Sil"
        tone="danger"
        loading={busy}
      />
    </>
  );
}
