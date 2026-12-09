'use client';

import { ExternalLink, MonitorPlay, Pencil, Plus, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CategoryView, DisplayMode, DisplayScreenView } from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { CopyField } from '../../../../components/ui/copy-field';
import { Segmented } from '../../../../components/ui/data';
import { Checkbox, FormField, Input, Select, Switch } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { ConfirmDialog, Drawer, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { errorMessage, fieldErrors, useApi } from '../../../../lib/use-api';

const MODE_LABELS: Record<DisplayMode, string> = {
  order_status: 'Sipariş takip',
  menu_board: 'Dijital menü',
};

function lastSeen(iso: string | null): string {
  if (!iso) return 'Henüz açılmadı';
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  return min < 2
    ? 'Şu an açık'
    : min < 60
      ? `${min} dk önce`
      : new Date(iso).toLocaleString('tr-TR');
}

export default function DisplaysPage() {
  const { can } = useSession();
  const toast = useToast();
  const { branches, selected, select } = useBranches();
  const branchId = selected !== 'all' ? selected : (branches[0]?.id ?? null);
  const allowed = branchId ? can('qr.manage', branchId) : can('qr.manage');
  const list = useApi<DisplayScreenView[]>(
    allowed && branchId ? `/branches/${branchId}/displays` : null,
  );
  const categories = useApi<CategoryView[]>(allowed ? '/categories' : null);
  const [editing, setEditing] = useState<{ screen: DisplayScreenView | null } | null>(null);
  const [rotating, setRotating] = useState<DisplayScreenView | null>(null);
  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  if (!allowed) return <ForbiddenState />;

  const rotate = async () => {
    if (!rotating || !branchId) return;
    try {
      await api(`/branches/${branchId}/displays/${rotating.id}/rotate`, { method: 'POST' });
      toast.success('Yeni bağlantı oluşturuldu; eski bağlantı artık çalışmaz.');
      setRotating(null);
      void list.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Salon Ekranları"
        description="Tezgâh TV'sinde hazırlanan/hazır sipariş numaraları veya dönen dijital menü. Ekranı tarayıcıda bağlantıyla açın; giriş gerekmez."
        actions={
          <div className="flex flex-wrap gap-2">
            {branches.length > 1 ? (
              <Select
                aria-label="Şube"
                value={branchId ?? ''}
                onChange={(e) => select(e.target.value)}
                className="w-52"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            ) : null}
            <Button
              onClick={() => setEditing({ screen: null })}
              icon={<Plus className="size-4" aria-hidden />}
            >
              Ekran ekle
            </Button>
          </div>
        }
      />

      {list.error ? (
        <ErrorState message={list.error.message} onRetry={list.reload} />
      ) : !list.data ? (
        <LoadingRows rows={3} />
      ) : list.data.length === 0 ? (
        <div className="rounded-card-lg border border-border bg-surface">
          <EmptyState
            icon={MonitorPlay}
            title="Ekran yok"
            description="Paket ve tezgâh siparişleri için sipariş takip ekranı ya da kasa önü için dijital menü ekleyin."
            action={<Button onClick={() => setEditing({ screen: null })}>Ekran ekle</Button>}
          />
        </div>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {list.data.map((s) => (
            <li
              key={s.id}
              className="space-y-3 rounded-card-lg border border-border bg-surface p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">{s.name}</div>
                  <div className="text-xs text-muted">{lastSeen(s.lastSeenAt)}</div>
                </div>
                <div className="flex gap-2">
                  <Badge tone="info">{MODE_LABELS[s.mode]}</Badge>
                  <Badge tone={s.isActive ? 'success' : 'neutral'}>
                    {s.isActive ? 'Açık' : 'Kapalı'}
                  </Badge>
                </div>
              </div>
              <CopyField label={`${s.name} bağlantısı`} value={`${origin}${s.path}`} />
              <div className="flex flex-wrap gap-2">
                <a
                  href={s.path}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-sm hover:bg-surface-muted"
                >
                  <ExternalLink className="size-4" aria-hidden /> Ekranı aç
                </a>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Pencil className="size-4" aria-hidden />}
                  onClick={() => setEditing({ screen: s })}
                >
                  Düzenle
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<RefreshCw className="size-4" aria-hidden />}
                  onClick={() => setRotating(s)}
                >
                  Bağlantıyı yenile
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {branchId ? (
        <ScreenDrawer
          branchId={branchId}
          state={editing}
          categories={categories.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void list.reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        open={rotating !== null}
        onClose={() => setRotating(null)}
        onConfirm={rotate}
        tone="danger"
        title="Bağlantıyı yenile"
        description="Eski bağlantıyla açık olan ekran çalışmayı durdurur; yeni bağlantıyı ekranda tekrar açmanız gerekir."
        confirmLabel="Yenile"
      />
    </>
  );
}

function ScreenDrawer({
  branchId,
  state,
  categories,
  onClose,
  onSaved,
}: {
  branchId: string;
  state: { screen: DisplayScreenView | null } | null;
  categories: CategoryView[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const s = state?.screen ?? null;
  const [name, setName] = useState('');
  const [mode, setMode] = useState<DisplayMode>('order_status');
  const [message, setMessage] = useState('');
  const [seconds, setSeconds] = useState('12');
  const [cats, setCats] = useState<string[]>([]);
  const [active, setActive] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!state) return;
    setName(s?.name ?? '');
    setMode(s?.mode ?? 'order_status');
    setMessage(s?.message ?? '');
    setSeconds(String(s?.slideSeconds ?? 12));
    setCats(s?.categoryIds ?? []);
    setActive(s?.isActive ?? true);
    setErrors({});
  }, [state, s]);

  const save = async () => {
    setSaving(true);
    setErrors({});
    try {
      await api(s ? `/branches/${branchId}/displays/${s.id}` : `/branches/${branchId}/displays`, {
        method: s ? 'PATCH' : 'POST',
        body: {
          name,
          mode,
          message: message.trim() || null,
          slideSeconds: Number(seconds) || 12,
          categoryIds: mode === 'menu_board' ? cats : [],
          isActive: active,
        },
      });
      toast.success(s ? 'Ekran güncellendi.' : 'Ekran eklendi.');
      onSaved();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const topLevel = categories.filter((c) => c.isActive);
  return (
    <Drawer
      open={state !== null}
      onClose={onClose}
      title={s ? 'Ekranı düzenle' : 'Yeni salon ekranı'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button loading={saving} onClick={save}>
            Kaydet
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <FormField label="Ad" required error={errors.name}>
          <Input
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder="ör. Tezgâh TV"
          />
        </FormField>
        <Segmented
          label="Ekran türü"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'order_status', label: 'Sipariş takip' },
            { value: 'menu_board', label: 'Dijital menü' },
          ]}
        />
        <p className="text-xs text-muted">
          {mode === 'order_status'
            ? 'Masasız (tezgâh, paket, online) siparişlerin yalnızca numarası gösterilir: hazırlananlar ve son 30 dakikada hazır olanlar. Masa siparişlerini garson getirir, ekranda çıkmaz.'
            : 'Kategoriler sırayla döner; fiyatlar şube fiyatı ve çalışan kampanyalarla günceldir. Tükenen ürün işaretlenir.'}
        </p>
        <FormField
          label={mode === 'menu_board' ? 'Duyuru' : 'Alt bilgi'}
          optional
          error={errors.message}
        >
          <Input value={message} maxLength={280} onChange={(e) => setMessage(e.target.value)} />
        </FormField>
        {mode === 'menu_board' ? (
          <>
            <FormField
              label="Sayfa süresi (saniye)"
              error={errors.slideSeconds}
              className="sm:max-w-40"
            >
              <Input
                inputMode="numeric"
                value={seconds}
                onChange={(e) => setSeconds(e.target.value)}
              />
            </FormField>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Gösterilecek kategoriler</legend>
              <p className="text-xs text-muted">Hiçbiri seçilmezse tüm kategoriler gösterilir.</p>
              {topLevel.map((c) => (
                <Checkbox
                  key={c.id}
                  label={c.name}
                  checked={cats.includes(c.id)}
                  onChange={(e) =>
                    setCats((prev) =>
                      e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id),
                    )
                  }
                />
              ))}
            </fieldset>
          </>
        ) : null}
        <Switch
          checked={active}
          onChange={setActive}
          label="Açık"
          description="Kapalı ekranın bağlantısı çalışmaz."
        />
      </div>
    </Drawer>
  );
}
