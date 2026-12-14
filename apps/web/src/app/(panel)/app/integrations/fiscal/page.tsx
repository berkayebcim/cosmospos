'use client';

import { KeyRound, Plus, Printer, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type {
  FiscalBridgeTokenIssued,
  FiscalDeviceView,
  FiscalSettingsView,
} from '@cosmospos/types';
import { useBranches } from '../../../../../components/shell/branch-context';
import { useSession } from '../../../../../components/session/session-provider';
import { Alert } from '../../../../../components/ui/alert';
import { Badge } from '../../../../../components/ui/badge';
import { Button } from '../../../../../components/ui/button';
import { CopyField } from '../../../../../components/ui/copy-field';
import { FormField, Input, Select, Switch } from '../../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
} from '../../../../../components/ui/layout';
import { ConfirmDialog, Modal, useToast } from '../../../../../components/ui/overlay';
import { api } from '../../../../../lib/auth-client';
import { formatDateTimeShort } from '../../../../../lib/format';
import { errorMessage, fieldErrors, useApi } from '../../../../../lib/use-api';

const CONNECTIONS = {
  gmp3: 'Kablolu / yerel ağ (GMP3)',
  tsm: 'Kablosuz (TSM)',
} as const;

const pct = (bps: string) => `%${(Number(bps) / 100).toLocaleString('tr-TR')}`;

export default function FiscalIntegrationsPage() {
  const { can } = useSession();
  const allowed = can('tenant.settings.manage');
  const settings = useApi<FiscalSettingsView>(allowed ? '/fiscal-devices' : null);
  const [editing, setEditing] = useState<FiscalDeviceView | 'new' | null>(null);
  if (!allowed) return <ForbiddenState />;
  if (settings.error) {
    return <ErrorState message={settings.error.message} onRetry={settings.reload} />;
  }
  if (!settings.data) return <LoadingRows rows={4} />;
  const s = settings.data;
  const brandName = (key: string) => s.brands.find((b) => b.key === key)?.name ?? key;
  const replace = (d: FiscalDeviceView) =>
    settings.setData((prev) =>
      prev
        ? {
            ...prev,
            devices: prev.devices.some((x) => x.id === d.id)
              ? prev.devices.map((x) => (x.id === d.id ? d : x))
              : [...prev.devices, d],
          }
        : prev,
    );

  return (
    <div className="space-y-4">
      <Alert tone="info" title="Mali fişi yazar kasanız basar">
        Tamamı ödenen adisyon, kasa ekranından yazar kasaya (ÖKC) gönderilir. Bağlantıyı, kasanın
        yanındaki bilgisayarda ya da üreticinin bulutunda çalışan bir köprü kurar. CosmosPos fişin
        basıldığını yalnızca köprü bildirdiğinde gösterir.
      </Alert>

      <section aria-labelledby="fiscal-brands" className="space-y-3">
        <h2 id="fiscal-brands" className="font-semibold">
          Markalar
        </h2>
        <ul className="divide-y divide-border rounded-card-lg border border-dashed border-border">
          {s.brands.map((b) => (
            <li key={b.key} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3">
              {b.ready ? <Badge tone="success">Hazır</Badge> : <Badge>Hazırlanıyor</Badge>}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {b.name}
                  {b.examples ? (
                    <span className="font-normal text-muted"> · {b.examples}</span>
                  ) : null}
                </p>
                {b.ready ? null : (
                  <p className="text-xs text-muted">
                    Üreticinin entegrasyon onayı ve test cihazıyla doğrulandıktan sonra açılacak.
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="fiscal-devices" className="space-y-3">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="fiscal-devices" className="font-semibold">
              Cihazlarınız
            </h2>
            <p className="text-sm text-muted">
              Şubedeki yazar kasaları, mali sicil numaraları ve KDV departmanlarıyla kaydedin.
            </p>
          </div>
          <Button
            size="sm"
            icon={<Plus className="size-4" aria-hidden />}
            onClick={() => setEditing('new')}
          >
            Cihaz ekle
          </Button>
        </header>
        {s.devices.length === 0 ? (
          <div className="rounded-card-lg border border-border bg-surface shadow-card">
            <EmptyState
              icon={Printer}
              title="Kayıtlı yazar kasa yok"
              description="Cihazı kaydedip köprü anahtarı oluşturduğunuzda, köprü bağlanınca kasa ekranında “Yazar kasaya gönder” görünür."
            />
          </div>
        ) : (
          <div className="grid items-start gap-4 xl:grid-cols-2">
            {s.devices.map((d) => (
              <DeviceCard
                key={d.id}
                device={d}
                brandName={brandName(d.brand)}
                brandReady={s.brands.find((b) => b.key === d.brand)?.ready ?? false}
                onEdit={() => setEditing(d)}
                onChange={replace}
              />
            ))}
          </div>
        )}
      </section>

      {editing ? (
        <DeviceModal
          device={editing === 'new' ? null : editing}
          brands={s.brands}
          onClose={() => setEditing(null)}
          onSaved={(d) => {
            replace(d);
            setEditing(null);
          }}
        />
      ) : null}
    </div>
  );
}

function DeviceCard({
  device: d,
  brandName,
  brandReady,
  onEdit,
  onChange,
}: {
  device: FiscalDeviceView;
  brandName: string;
  brandReady: boolean;
  onEdit: () => void;
  onChange: (d: FiscalDeviceView) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'issue' | 'revoke' | null>(null);
  const [issued, setIssued] = useState<FiscalBridgeTokenIssued | null>(null);
  const depts = Object.entries(d.departments).sort(([a], [b]) => Number(a) - Number(b));

  const issue = async () => {
    setBusy(true);
    try {
      const r = await api<FiscalBridgeTokenIssued>(`/fiscal-devices/${d.id}/bridge-token`, {
        method: 'POST',
      });
      setIssued(r);
      onChange({
        ...d,
        bridge: { paired: true, hint: r.hint, version: null, lastSeenAt: null, online: false },
      });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };
  const revoke = async () => {
    setBusy(true);
    try {
      onChange(
        await api<FiscalDeviceView>(`/fiscal-devices/${d.id}/bridge-revoke`, { method: 'POST' }),
      );
      toast.success('Köprü anahtarı iptal edildi.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  return (
    <section
      aria-labelledby={`okc-${d.id}`}
      className="space-y-4 rounded-card-lg border border-border bg-surface p-6 shadow-card"
    >
      <header className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <Printer className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={`okc-${d.id}`} className="font-semibold">
              {d.name}
            </h3>
            {!d.isActive ? (
              <Badge>Kullanım dışı</Badge>
            ) : d.bridge.online ? (
              <Badge tone="success" dot>
                Köprü bağlı
              </Badge>
            ) : d.bridge.paired ? (
              <Badge tone="warning" dot>
                Köprü çevrim dışı
              </Badge>
            ) : (
              <Badge>Köprü yok</Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-muted">
            {d.branch.name} · {brandName}
            {d.model ? ` ${d.model}` : ''} · Sicil {d.serialNo}
          </p>
        </div>
      </header>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">Bağlantı</dt>
          <dd>{CONNECTIONS[d.connection]}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">KDV departmanları</dt>
          <dd>
            {depts.length
              ? depts.map(([rate, dep]) => `${pct(rate)} → ${dep}`).join(', ')
              : 'Tanımlı değil'}
          </dd>
        </div>
        {d.bridge.paired ? (
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted">Köprü</dt>
            <dd>
              Anahtar …{d.bridge.hint}
              {d.bridge.lastSeenAt
                ? ` · son görülme ${formatDateTimeShort(d.bridge.lastSeenAt)}`
                : ' · henüz bağlanmadı'}
              {d.bridge.version ? ` · ${d.bridge.version}` : ''}
            </dd>
          </div>
        ) : null}
      </dl>
      {!brandReady ? (
        <p className="text-xs text-muted">
          {brandName} için CosmosPos köprüsü henüz hazır değil. Cihaz kaydı ve departmanlar
          saklanır; köprü bağlanana kadar fiş gönderilmez.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={onEdit}>
          Düzenle
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={<KeyRound className="size-4" aria-hidden />}
          onClick={() => (d.bridge.paired ? setConfirm('issue') : void issue())}
          loading={busy && confirm !== 'revoke'}
        >
          {d.bridge.paired ? 'Yeni köprü anahtarı' : 'Köprü anahtarı oluştur'}
        </Button>
        {d.bridge.paired ? (
          <Button
            size="sm"
            variant="danger"
            icon={<Trash2 className="size-4" aria-hidden />}
            onClick={() => setConfirm('revoke')}
          >
            Anahtarı iptal et
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={() => void (confirm === 'issue' ? issue() : revoke())}
        loading={busy}
        title={confirm === 'issue' ? 'Yeni anahtar oluşturulsun mu?' : 'Anahtar iptal edilsin mi?'}
        confirmLabel={confirm === 'issue' ? 'Oluştur' : 'İptal et'}
        description={
          confirm === 'issue'
            ? 'Eski anahtar hemen geçersiz olur; köprüye yeni anahtarı girmeniz gerekir.'
            : 'Köprü bağlantısı kesilir; bu cihaza fiş gönderilemez.'
        }
      />
      {issued ? (
        <Modal
          open
          onClose={() => setIssued(null)}
          title="Köprü anahtarı"
          footer={<Button onClick={() => setIssued(null)}>Kopyaladım</Button>}
        >
          <div className="grid gap-4">
            <Alert tone="warning">
              Anahtar yalnızca şimdi gösterilir. Köprü programına girin; kaybederseniz yenisini
              oluşturun.
            </Alert>
            <CopyField label="Anahtar" value={issued.token} />
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

function DeviceModal({
  device,
  brands,
  onClose,
  onSaved,
}: {
  device: FiscalDeviceView | null;
  brands: FiscalSettingsView['brands'];
  onClose: () => void;
  onSaved: (d: FiscalDeviceView) => void;
}) {
  const toast = useToast();
  const { branches } = useBranches();
  const [form, setForm] = useState({
    branchId: device?.branch.id ?? branches[0]?.id ?? '',
    name: device?.name ?? '',
    brand: device?.brand ?? brands[0]?.key ?? '',
    model: device?.model ?? '',
    serialNo: device?.serialNo ?? '',
    connection: device?.connection ?? 'gmp3',
    isActive: device?.isActive ?? true,
  });
  const [depts, setDepts] = useState<{ rate: string; dep: string }[]>(
    device
      ? Object.entries(device.departments).map(([rate, dep]) => ({
          rate: String(Number(rate) / 100),
          dep: String(dep),
        }))
      : [{ rate: '', dep: '' }],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    const departments: Record<string, number> = {};
    for (const row of depts) {
      if (!row.rate.trim() && !row.dep.trim()) continue;
      const rate = Math.round(Number(row.rate.replace(',', '.')) * 100);
      const dep = Number(row.dep);
      if (!Number.isFinite(rate) || rate < 0 || rate > 10_000 || !Number.isInteger(dep)) {
        setErrors({ departments: 'KDV oranı ve departman numarası sayı olmalı.' });
        return;
      }
      departments[String(rate)] = dep;
    }
    setBusy(true);
    setErrors({});
    try {
      const saved = await api<FiscalDeviceView>(
        device ? `/fiscal-devices/${device.id}` : '/fiscal-devices',
        {
          method: device ? 'PUT' : 'POST',
          body: { ...form, model: form.model.trim() || null, departments },
        },
      );
      toast.success(device ? 'Cihaz güncellendi.' : 'Cihaz kaydedildi.');
      onSaved(saved);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={device ? 'Yazar kasayı düzenle' : 'Yazar kasa ekle'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Şube" required error={errors.branchId}>
          <Select value={form.branchId} onChange={(e) => set('branchId', e.target.value)}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Cihaz adı" required error={errors.name}>
          <Input
            value={form.name}
            placeholder="Kasa 1"
            onChange={(e) => set('name', e.target.value)}
          />
        </FormField>
        <FormField label="Marka" required error={errors.brand}>
          <Select value={form.brand} onChange={(e) => set('brand', e.target.value)}>
            {brands.map((b) => (
              <option key={b.key} value={b.key}>
                {b.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Model" error={errors.model}>
          <Input
            value={form.model}
            placeholder={brands.find((b) => b.key === form.brand)?.examples || undefined}
            onChange={(e) => set('model', e.target.value)}
          />
        </FormField>
        <FormField
          label="Mali sicil no"
          required
          hint="Cihazın üzerindeki etikette yazar."
          error={errors.serialNo}
        >
          <Input
            value={form.serialNo}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => set('serialNo', e.target.value.toUpperCase())}
          />
        </FormField>
        <FormField label="Bağlantı" required error={errors.connection}>
          <Select
            value={form.connection}
            onChange={(e) => set('connection', e.target.value as 'gmp3' | 'tsm')}
          >
            {Object.entries(CONNECTIONS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </FormField>
        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="text-sm font-medium">KDV departmanları</legend>
          <p className="text-xs text-muted">
            Her KDV oranı için cihazda tanımlı departman numarasını girin. Departmanı olmayan
            orandaki ürünler yazar kasaya gönderilmez.
          </p>
          {depts.map((row, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                aria-label="KDV oranı (%)"
                inputMode="decimal"
                placeholder="KDV %"
                value={row.rate}
                onChange={(e) =>
                  setDepts(depts.map((r, j) => (j === i ? { ...r, rate: e.target.value } : r)))
                }
              />
              <Input
                aria-label="Departman no"
                inputMode="numeric"
                placeholder="Departman"
                value={row.dep}
                onChange={(e) =>
                  setDepts(depts.map((r, j) => (j === i ? { ...r, dep: e.target.value } : r)))
                }
              />
              <Button
                size="sm"
                variant="ghost"
                aria-label="Satırı sil"
                icon={<Trash2 className="size-4" aria-hidden />}
                onClick={() => setDepts(depts.filter((_, j) => j !== i))}
              />
            </div>
          ))}
          {errors.departments ? <p className="text-xs text-danger">{errors.departments}</p> : null}
          <Button
            size="sm"
            variant="secondary"
            icon={<Plus className="size-4" aria-hidden />}
            onClick={() => setDepts([...depts, { rate: '', dep: '' }])}
          >
            Oran ekle
          </Button>
        </fieldset>
        <div className="sm:col-span-2">
          <Switch
            checked={form.isActive}
            onChange={(v) => set('isActive', v)}
            label="Kullanımda"
            description="Kapalıyken bu cihaza fiş gönderilmez."
          />
        </div>
      </div>
    </Modal>
  );
}
