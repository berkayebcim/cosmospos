'use client';

import { BadgePercent, Pencil, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  CampaignKind,
  CampaignView,
  CategoryView,
  Paginated,
  ProductSummary,
} from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { DataTable, SearchInput, Segmented } from '../../../../components/ui/data';
import { Checkbox, FormField, Input, Select, Switch } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { Drawer, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { formatMoney, inputToMinor, minorToInput } from '../../../../lib/money';
import { errorMessage, fieldErrors, qs, useApi } from '../../../../lib/use-api';

const DAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

function schedule(c: CampaignView): string {
  const parts: string[] = [];
  parts.push(
    c.daysOfWeek.length === 0 || c.daysOfWeek.length === 7
      ? 'Her gün'
      : c.daysOfWeek.map((d) => DAYS[d - 1]).join(', '),
  );
  parts.push(c.startTime ? `${c.startTime}–${c.endTime}` : 'tüm gün');
  if (c.startsOn || c.endsOn) parts.push(`${c.startsOn ?? '…'} → ${c.endsOn ?? '…'}`);
  return parts.join(' · ');
}

export default function CampaignsPage() {
  const { can } = useSession();
  const list = useApi<CampaignView[]>(can('menu.view') ? '/campaigns' : null);
  const categories = useApi<CategoryView[]>(can('menu.view') ? '/categories' : null);
  const [editing, setEditing] = useState<{ c: CampaignView | null } | null>(null);
  const canEdit = can('product.edit', null);

  if (!can('menu.view')) return <ForbiddenState />;
  const catName = (id: string) => categories.data?.find((c) => c.id === id)?.name ?? '—';

  return (
    <>
      <PageHeader
        title="Kampanyalar"
        description="Gün, saat ve tarih aralığına göre indirim veya sabit fiyat. Liste fiyatı değişmez; kampanya sipariş anında sunucuda uygulanır ve QR menü, garson, kasa ve menü ekranında görünür. Online platform siparişlerine uygulanmaz."
        actions={
          canEdit ? (
            <Button
              onClick={() => setEditing({ c: null })}
              icon={<Plus className="size-4" aria-hidden />}
            >
              Kampanya ekle
            </Button>
          ) : null
        }
      />
      <div className="rounded-card-lg border border-border bg-surface">
        {list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="p-6">
            <LoadingRows rows={4} />
          </div>
        ) : list.data.length === 0 ? (
          <EmptyState
            icon={BadgePercent}
            title="Kampanya yok"
            description="Öğle indirimi, hafta sonu menüsü veya “bugün kahve 50 TL” gibi dönemli fiyatlar tanımlayın."
            action={
              canEdit ? (
                <Button onClick={() => setEditing({ c: null })}>Kampanya ekle</Button>
              ) : undefined
            }
          />
        ) : (
          <DataTable<CampaignView>
            caption="Kampanyalar"
            rows={list.data}
            rowKey={(c) => c.id}
            columns={[
              {
                key: 'name',
                header: 'Kampanya',
                cell: (c) => (
                  <div>
                    <div className="font-medium">{c.name}</div>
                    <div className="text-xs text-muted">
                      {c.productIds.length ? `${c.productIds.length} ürün` : ''}
                      {c.productIds.length && c.categoryIds.length ? ' · ' : ''}
                      {c.categoryIds.map(catName).join(', ')}
                    </div>
                  </div>
                ),
              },
              {
                key: 'value',
                header: 'İndirim',
                cell: (c) =>
                  c.kind === 'percent'
                    ? `%${c.percent}`
                    : `${formatMoney(c.priceMinor ?? 0)} sabit`,
              },
              { key: 'when', header: 'Zaman', hideOnMobile: true, cell: schedule },
              {
                key: 'branch',
                header: 'Şube',
                hideOnMobile: true,
                cell: (c) => c.branch?.name ?? 'Tüm şubeler',
              },
              {
                key: 'status',
                header: 'Durum',
                cell: (c) =>
                  !c.isActive ? (
                    <Badge tone="neutral">Kapalı</Badge>
                  ) : c.activeNow ? (
                    <Badge tone="success">Şu an geçerli</Badge>
                  ) : (
                    <Badge tone="info">Planlandı</Badge>
                  ),
              },
              ...(canEdit
                ? [
                    {
                      key: 'edit',
                      header: '',
                      cell: (c: CampaignView) => (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Pencil className="size-4" aria-hidden />}
                          onClick={() => setEditing({ c })}
                        >
                          Düzenle
                        </Button>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </div>
      <CampaignDrawer
        state={editing}
        categories={categories.data ?? []}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void list.reload();
        }}
      />
    </>
  );
}

function CampaignDrawer({
  state,
  categories,
  onClose,
  onSaved,
}: {
  state: { c: CampaignView | null } | null;
  categories: CategoryView[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { branches } = useBranches();
  const c = state?.c ?? null;
  const [name, setName] = useState('');
  const [branchId, setBranchId] = useState('');
  const [kind, setKind] = useState<CampaignKind>('percent');
  const [percent, setPercent] = useState('');
  const [price, setPrice] = useState('');
  const [productIds, setProductIds] = useState<string[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [days, setDays] = useState<number[]>([]);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [startsOn, setStartsOn] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [active, setActive] = useState(true);
  const [search, setSearch] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const products = useApi<Paginated<ProductSummary>>(
    state ? `/products${qs({ search: search || undefined, pageSize: 100 })}` : null,
  );

  useEffect(() => {
    if (!state) return;
    setName(c?.name ?? '');
    setBranchId(c?.branch?.id ?? '');
    setKind(c?.kind ?? 'percent');
    setPercent(c?.percent?.toString() ?? '');
    setPrice(typeof c?.priceMinor === 'number' ? minorToInput(c.priceMinor) : '');
    setProductIds(c?.productIds ?? []);
    setCategoryIds(c?.categoryIds ?? []);
    setDays(c?.daysOfWeek ?? []);
    setStartTime(c?.startTime ?? '');
    setEndTime(c?.endTime ?? '');
    setStartsOn(c?.startsOn ?? '');
    setEndsOn(c?.endsOn ?? '');
    setActive(c?.isActive ?? true);
    setSearch('');
    setErrors({});
  }, [state, c]);

  const picked = useMemo(() => new Set(productIds), [productIds]);
  const toggle = (list: string[], id: string, on: boolean) =>
    on ? [...list, id] : list.filter((x) => x !== id);

  const save = async () => {
    setSaving(true);
    setErrors({});
    try {
      await api(c ? `/campaigns/${c.id}` : '/campaigns', {
        method: c ? 'PUT' : 'POST',
        body: {
          name,
          branchId: branchId || null,
          kind,
          percent: kind === 'percent' ? Number(percent.replace(',', '.')) || null : null,
          priceMinor: kind === 'fixed_price' ? inputToMinor(price) : null,
          productIds,
          categoryIds: kind === 'percent' ? categoryIds : [],
          daysOfWeek: days,
          startTime: startTime || null,
          endTime: endTime || null,
          startsOn: startsOn || null,
          endsOn: endsOn || null,
          isActive: active,
        },
      });
      toast.success(c ? 'Kampanya güncellendi.' : 'Kampanya eklendi.');
      onSaved();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={state !== null}
      onClose={onClose}
      title={c ? 'Kampanyayı düzenle' : 'Yeni kampanya'}
      description="Birden fazla kampanya aynı ürüne uyarsa müşteri için en düşük fiyat geçerli olur. Ekstralar indirime girmez."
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
      <div className="space-y-5">
        <FormField label="Ad" required error={errors.name} hint="Menüde fiyatın yanında görünür.">
          <Input
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder="ör. Öğle indirimi"
          />
        </FormField>
        <FormField label="Şube" error={errors.branchId}>
          <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">Tüm şubeler</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </FormField>
        <Segmented
          label="Kampanya türü"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'percent', label: 'Yüzde indirim' },
            { value: 'fixed_price', label: 'Sabit fiyat' },
          ]}
        />
        {kind === 'percent' ? (
          <FormField label="İndirim (%)" required error={errors.percent} className="sm:max-w-40">
            <Input
              inputMode="decimal"
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
            />
          </FormField>
        ) : (
          <FormField
            label="Kampanya fiyatı (₺)"
            required
            error={errors.priceMinor}
            hint="Yalnızca seçenekleri (boy vb.) olmayan ürünlere uygulanır."
            className="sm:max-w-52"
          >
            <Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </FormField>
        )}

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Günler</legend>
          <div className="flex flex-wrap gap-3">
            {DAYS.map((d, i) => (
              <Checkbox
                key={d}
                label={d}
                checked={days.includes(i + 1)}
                onChange={(e) =>
                  setDays((prev) =>
                    e.target.checked ? [...prev, i + 1] : prev.filter((x) => x !== i + 1),
                  )
                }
              />
            ))}
          </div>
          <p className="text-xs text-muted">Hiçbiri seçilmezse her gün geçerlidir.</p>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Başlangıç saati" optional error={errors.startTime}>
            <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </FormField>
          <FormField
            label="Bitiş saati"
            optional
            error={errors.endTime}
            hint="Bitiş başlangıçtan erkense gece yarısını geçer."
          >
            <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
          </FormField>
          <FormField label="Başlangıç tarihi" optional error={errors.startsOn}>
            <Input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
          </FormField>
          <FormField label="Bitiş tarihi" optional error={errors.endsOn}>
            <Input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
          </FormField>
        </div>

        {kind === 'percent' ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Kategoriler</legend>
            {errors.categoryIds ? (
              <p className="text-sm text-danger">{errors.categoryIds}</p>
            ) : null}
            <div className="grid gap-2 sm:grid-cols-2">
              {categories.map((cat) => (
                <Checkbox
                  key={cat.id}
                  label={cat.name}
                  checked={categoryIds.includes(cat.id)}
                  onChange={(e) => setCategoryIds((p) => toggle(p, cat.id, e.target.checked))}
                />
              ))}
            </div>
          </fieldset>
        ) : null}

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">
            Ürünler {productIds.length ? `(${productIds.length} seçili)` : ''}
          </legend>
          {errors.productIds ? <p className="text-sm text-danger">{errors.productIds}</p> : null}
          <SearchInput value={search} onChange={setSearch} placeholder="Ürün ara" />
          {!products.data ? (
            <LoadingRows rows={3} />
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto rounded-xl border border-border p-3">
              {products.data.items.map((p) => (
                <Checkbox
                  key={p.id}
                  label={`${p.name} · ${formatMoney(p.basePriceMinor)}${p.variantCount ? ' (seçenekli)' : ''}`}
                  checked={picked.has(p.id)}
                  onChange={(e) => setProductIds((prev) => toggle(prev, p.id, e.target.checked))}
                />
              ))}
            </div>
          )}
        </fieldset>
        <Switch checked={active} onChange={setActive} label="Açık" />
      </div>
    </Drawer>
  );
}
