'use client';

import { KeyRound, Link2, Plus, Settings2, Shuffle, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type {
  DeliveryChannelSecret,
  DeliveryChannelView,
  DeliveryMappingRow,
  DeliveryProvider,
  PlatformMenuItem,
} from '@cosmospos/types';
import { DELIVERY_CREDENTIAL_FIELDS } from '@cosmospos/validation';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Alert } from '../../../../components/ui/alert';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { CopyField } from '../../../../components/ui/copy-field';
import { FormField, Input, Select, Switch } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
} from '../../../../components/ui/layout';
import { ConfirmDialog, Drawer, Modal, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { apiBaseUrl } from '../../../../lib/api';
import {
  CHANNEL_STATUS,
  PROVIDER_HINTS,
  PROVIDER_LABELS,
  PROVIDERS,
} from '../../../../lib/delivery';
import { errorMessage, fieldErrors, useApi } from '../../../../lib/use-api';

import { useMenuProducts, VariantSelect } from '../../../../components/delivery/menu-pick';

type Creds = Record<string, string>;

export default function DeliveryIntegrationsPage() {
  const { can, hasModule } = useSession();
  const { branches, selected } = useBranches();
  const branchId = selected === 'all' ? undefined : selected;
  const manage = can('delivery.manage');
  const channels = useApi<DeliveryChannelView[]>(
    manage && hasModule('module.integrations') ? '/delivery/channels' : null,
  );
  const { reload } = channels;
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<DeliveryChannelSecret | null>(null);
  const [settings, setSettings] = useState<DeliveryChannelView | null>(null);
  const [mapping, setMapping] = useState<DeliveryChannelView | null>(null);

  if (!manage) return <ForbiddenState />;
  if (!hasModule('module.integrations')) {
    return (
      <Alert tone="info" title="Paketinizde yemek platformu bağlantısı yok">
        Yemeksepeti, Getir Yemek ve Trendyol Yemek bağlantısı için paketinizi Abonelik sayfasından
        yükseltebilirsiniz.
      </Alert>
    );
  }

  const list = (channels.data ?? []).filter((c) => !branchId || c.branch.id === branchId);

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 className="text-lg font-semibold">Yemek platformları</h2>
          <p className="mt-1 text-sm text-muted">
            Trendyol Yemek, Getir Yemek ve Yemeksepeti, platformun size verdiği API anahtarlarıyla
            bağlanır: siparişler kendiliğinden gelir; kabul, ret, hazır ve teslim bilgileri
            platforma otomatik iletilir. Açık API&apos;si olmayan Migros Yemek siparişleri elle
            girilir ya da imzalı webhook ile alınır. Gelen siparişleri Online Siparişler ekranından
            takip edersiniz.
          </p>
        </div>
        <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
          Platform bağla
        </Button>
      </div>

      {channels.error ? (
        <ErrorState message={channels.error.message} onRetry={reload} />
      ) : !channels.data ? (
        <div className="rounded-card-lg border border-border bg-surface px-6 py-4">
          <LoadingRows rows={4} />
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-card-lg border border-border bg-surface">
          <EmptyState
            icon={Link2}
            title="Henüz platform bağlanmadı"
            description="Şubenizin platformdaki mağaza kodunu ve API anahtarlarını girerek başlayın; ardından platform ürünlerini menünüzle eşleştirin."
          />
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => (
            <ChannelCard
              key={c.id}
              channel={c}
              onSettings={() => setSettings(c)}
              onMapping={() => setMapping(c)}
            />
          ))}
        </div>
      )}

      {creating ? (
        <CreateChannelModal
          branches={branches}
          defaultBranch={branchId ?? (branches.length === 1 ? branches[0]!.id : '')}
          onClose={() => setCreating(false)}
          onCreated={(s) => {
            setCreating(false);
            setSecret(s);
            void reload();
          }}
        />
      ) : null}
      {secret ? <SecretModal secret={secret} onClose={() => setSecret(null)} /> : null}
      {settings ? (
        <SettingsDrawer
          channel={settings}
          onClose={() => setSettings(null)}
          onSaved={() => void reload()}
          onRotated={(s) => {
            setSettings(null);
            setSecret(s);
          }}
        />
      ) : null}
      {mapping ? (
        <MappingDrawer
          channel={mapping}
          manage
          onClose={() => setMapping(null)}
          onSaved={() => void reload()}
        />
      ) : null}
    </>
  );
}

function ChannelCard({
  channel: c,
  onSettings,
  onMapping,
}: {
  channel: DeliveryChannelView;
  onSettings: () => void;
  onMapping: () => void;
}) {
  const st = CHANNEL_STATUS[c.status] ?? CHANNEL_STATUS.pending!;
  return (
    <article className="rounded-card-lg border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{PROVIDER_LABELS[c.provider]}</h3>
          <p className="text-sm text-muted">
            {c.branch.name} · Mağaza {c.externalStoreId}
          </p>
        </div>
        <Badge tone={st.tone} dot>
          {st.label}
        </Badge>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted">Eşleşen ürün</dt>
        <dd className="text-right tabular-nums">{c.mappedProducts}</dd>
        <dt className="text-muted">Son sipariş</dt>
        <dd className="text-right">
          {c.lastOrderAt ? new Date(c.lastOrderAt).toLocaleString('tr-TR') : '—'}
        </dd>
        <dt className="text-muted">Otomatik kabul</dt>
        <dd className="text-right">{c.autoAccept ? 'Açık' : 'Kapalı'}</dd>
        <dt className="text-muted">Platform API’si</dt>
        <dd className="text-right">
          {!c.officialAdapter
            ? 'Açık API yok'
            : !c.hasCredentials
              ? 'Anahtar girilmedi'
              : c.status === 'active'
                ? 'Bağlı'
                : 'Test edilmedi'}
        </dd>
      </dl>
      {c.lastError ? (
        <p className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">
          Son hata ({c.lastErrorAt ? new Date(c.lastErrorAt).toLocaleString('tr-TR') : ''}):{' '}
          {c.lastError}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          icon={<Shuffle className="size-4" aria-hidden />}
          onClick={onMapping}
        >
          Ürün eşleştirme
        </Button>
        <Button size="sm" icon={<Settings2 className="size-4" aria-hidden />} onClick={onSettings}>
          Bağlantı ayarları
        </Button>
      </div>
    </article>
  );
}

/** The keys each platform issues; an integrator's free-form keys where there is no API. */
function CredentialFields({
  provider,
  values,
  errors,
  onChange,
}: {
  provider: DeliveryProvider;
  values: Creds;
  errors: Record<string, string>;
  onChange: (v: Creds) => void;
}) {
  return (
    <div className="grid gap-3 rounded-xl border border-border p-4">
      <div>
        <h3 className="font-medium">API bilgileri</h3>
        <p className="mt-1 text-sm text-muted">
          Platformun size verdiği anahtarlar. Şifreli saklanır, bir daha gösterilmez.
        </p>
      </div>
      {DELIVERY_CREDENTIAL_FIELDS[provider].map((f) => (
        <FormField key={f.key} label={f.label} hint={f.hint} error={errors[`credentials.${f.key}`]}>
          <Input
            type={f.secret ? 'password' : 'text'}
            autoComplete="off"
            maxLength={500}
            value={values[f.key] ?? ''}
            onChange={(e) => onChange({ ...values, [f.key]: e.target.value })}
          />
        </FormField>
      ))}
    </div>
  );
}

const toCredentials = (values: Creds) => {
  const filled = Object.entries(values)
    .map(([k, v]) => [k, v.trim()] as const)
    .filter(([, v]) => v);
  return filled.length ? Object.fromEntries(filled) : undefined;
};

function CreateChannelModal({
  branches,
  defaultBranch,
  onClose,
  onCreated,
}: {
  branches: { id: string; name: string }[];
  defaultBranch: string;
  onClose: () => void;
  onCreated: (s: DeliveryChannelSecret) => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState({
    branchId: defaultBranch,
    provider: 'yemeksepeti' as DeliveryProvider,
    externalStoreId: '',
    autoAccept: false,
    commission: '',
  });
  const [creds, setCreds] = useState<Creds>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const res = await api<DeliveryChannelSecret>('/delivery/channels', {
        method: 'POST',
        body: {
          branchId: form.branchId,
          provider: form.provider,
          externalStoreId: form.externalStoreId,
          autoAccept: form.autoAccept,
          commissionBps: Math.round(Number(form.commission.replace(',', '.') || 0) * 100),
          credentials: toCredentials(creds),
        },
      });
      toast.success(`${PROVIDER_LABELS[form.provider]} bağlandı.`);
      onCreated(res);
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
      title="Platform bağla"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button loading={busy} onClick={save}>
            Bağla
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Platform" required error={errors.provider}>
          <Select
            value={form.provider}
            onChange={(e) => {
              setForm({ ...form, provider: e.target.value as DeliveryProvider });
              setCreds({});
            }}
          >
            {PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_LABELS[p]}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Şube" required error={errors.branchId}>
          <Select
            value={form.branchId}
            onChange={(e) => setForm({ ...form, branchId: e.target.value })}
          >
            <option value="">Seçin</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField
          label="Platformdaki mağaza kodu"
          required
          hint={PROVIDER_HINTS[form.provider]}
          error={errors.externalStoreId}
        >
          <Input
            maxLength={120}
            value={form.externalStoreId}
            onChange={(e) => setForm({ ...form, externalStoreId: e.target.value })}
          />
        </FormField>
        <FormField
          label="Platform komisyonu (%)"
          optional
          hint="Sözleşmenizdeki oran; yalnızca net gelir hesabı için."
          error={errors.commissionBps}
        >
          <Input
            inputMode="decimal"
            value={form.commission}
            onChange={(e) => setForm({ ...form, commission: e.target.value })}
          />
        </FormField>
        <div className="sm:col-span-2">
          <Switch
            checked={form.autoAccept}
            onChange={(v) => setForm({ ...form, autoAccept: v })}
            label="Siparişleri otomatik kabul et"
            description="Açıksa gelen sipariş onay beklemeden mutfağa düşer."
          />
        </div>
        {DELIVERY_CREDENTIAL_FIELDS[form.provider].length ? (
          <div className="sm:col-span-2">
            <CredentialFields
              provider={form.provider}
              values={creds}
              errors={errors}
              onChange={setCreds}
            />
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function SecretModal({ secret, onClose }: { secret: DeliveryChannelSecret; onClose: () => void }) {
  const url = `${apiBaseUrl() ?? ''}${secret.channel.webhookPath}`;
  return (
    <Modal
      open
      onClose={onClose}
      title="Webhook bilgileri"
      size="lg"
      footer={<Button onClick={onClose}>Kaydettim, kapat</Button>}
    >
      <div className="grid gap-4">
        <Alert tone="warning" title="Gizli anahtar yalnızca bir kez gösterilir">
          Bu bilgileri yalnızca güvendiğiniz entegratörle paylaşın. Kaybederseniz Ayarlar’dan yeni
          anahtar üretebilirsiniz; eskisi o anda geçersiz olur.
        </Alert>
        <CopyField label="Webhook adresi" value={url} />
        <CopyField label="İmza anahtarı" value={secret.webhookSecret} />
        <p className="text-xs text-muted">
          İstekler <code>X-CosmosPos-Timestamp</code> (unix saniye) ve{' '}
          <code>X-CosmosPos-Signature: sha256=&lt;HMAC(anahtar, zaman.gövde)&gt;</code>{' '}
          başlıklarıyla imzalanmalıdır; 5 dakikadan eski istekler reddedilir.
        </p>
      </div>
    </Modal>
  );
}

function SettingsDrawer({
  channel,
  onClose,
  onSaved,
  onRotated,
}: {
  channel: DeliveryChannelView;
  onClose: () => void;
  onSaved: () => void;
  onRotated: (s: DeliveryChannelSecret) => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState({
    externalStoreId: channel.externalStoreId,
    autoAccept: channel.autoAccept,
    commission: String(channel.commissionBps / 100),
    prepMinutes: String(channel.prepMinutes),
    open: channel.status !== 'disabled',
  });
  const [creds, setCreds] = useState<Creds>({});
  const [clearCreds, setClearCreds] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const credentials = clearCreds ? null : toCredentials(creds);
      await api(`/delivery/channels/${channel.id}`, {
        method: 'PATCH',
        body: {
          externalStoreId: form.externalStoreId,
          autoAccept: form.autoAccept,
          commissionBps: Math.round(Number(form.commission.replace(',', '.') || 0) * 100),
          prepMinutes: Number(form.prepMinutes),
          // Saving must not open a channel whose keys were never tested.
          ...(form.open !== (channel.status !== 'disabled')
            ? { status: form.open ? 'active' : 'disabled' }
            : {}),
          ...(credentials !== undefined ? { credentials } : {}),
        },
      });
      toast.success('Kanal güncellendi.');
      onSaved();
      onClose();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const [testing, setTesting] = useState(false);
  const test = async () => {
    setTesting(true);
    try {
      const r = await api<{ ok: boolean; message: string }>(
        `/delivery/channels/${channel.id}/test`,
        { method: 'POST' },
      );
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setTesting(false);
    }
  };
  const rotate = async () => {
    setBusy(true);
    try {
      onRotated(
        await api<DeliveryChannelSecret>(`/delivery/channels/${channel.id}/rotate-secret`, {
          method: 'POST',
        }),
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      setRotating(false);
    }
  };
  return (
    <Drawer
      open
      onClose={onClose}
      title={`${PROVIDER_LABELS[channel.provider]} · ${channel.branch.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button loading={busy} onClick={save}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Switch
          checked={form.open}
          onChange={(v) => setForm({ ...form, open: v })}
          label="Sipariş alımı açık"
          description="Kapalıyken bu kanaldan gelen siparişler reddedilir."
        />
        <Switch
          checked={form.autoAccept}
          onChange={(v) => setForm({ ...form, autoAccept: v })}
          label="Otomatik kabul"
        />
        <FormField
          label="Mağaza kodu"
          required
          hint={PROVIDER_HINTS[channel.provider]}
          error={errors.externalStoreId}
        >
          <Input
            value={form.externalStoreId}
            onChange={(e) => setForm({ ...form, externalStoreId: e.target.value })}
          />
        </FormField>
        <FormField label="Komisyon (%)" error={errors.commissionBps}>
          <Input
            inputMode="decimal"
            value={form.commission}
            onChange={(e) => setForm({ ...form, commission: e.target.value })}
          />
        </FormField>
        <FormField
          label="Hazırlama süresi (dakika)"
          hint="Sipariş kabul edilirken platforma bildirilir."
          error={errors.prepMinutes}
        >
          <Input
            inputMode="numeric"
            value={form.prepMinutes}
            onChange={(e) => setForm({ ...form, prepMinutes: e.target.value })}
          />
        </FormField>
        {channel.pluginPath ? (
          <FormField
            label="Eklenti adresi (plugin base URL)"
            hint="Yemeksepeti entegrasyon ekibine bu adresi verin; siparişler buraya gönderilir."
          >
            <CopyField
              label="Eklenti adresi"
              value={`${apiBaseUrl() ?? ''}${channel.pluginPath}`}
            />
          </FormField>
        ) : null}
        {DELIVERY_CREDENTIAL_FIELDS[channel.provider].length ? (
          <>
            <CredentialFields
              provider={channel.provider}
              values={creds}
              errors={errors}
              onChange={setCreds}
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">
                {channel.hasCredentials
                  ? 'Kayıtlı anahtar var. Yenisini girerseniz tamamı değişir.'
                  : 'Kayıtlı anahtar yok.'}
              </p>
              {channel.hasCredentials ? (
                <Button size="sm" variant="secondary" loading={testing} onClick={test}>
                  Bağlantıyı sına
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
        {channel.hasCredentials ? (
          <Switch
            checked={clearCreds}
            onChange={setClearCreds}
            label="Kayıtlı API bilgilerini sil"
          />
        ) : null}
        <div className="rounded-xl border border-border p-4">
          <h3 className="font-medium">Webhook imza anahtarı</h3>
          <p className="mt-1 text-sm text-muted">
            Yeni anahtar üretildiğinde eskisi hemen geçersiz olur.
          </p>
          <Button
            className="mt-3"
            size="sm"
            variant="secondary"
            icon={<KeyRound className="size-4" aria-hidden />}
            onClick={() => setRotating(true)}
          >
            Yeni anahtar üret
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={rotating}
        onClose={() => setRotating(false)}
        title="Yeni imza anahtarı üretilsin mi?"
        description="Entegratörünüz yeni anahtarı girene kadar bu kanaldan sipariş gelmez."
        confirmLabel="Üret"
        tone="primary"
        loading={busy}
        onConfirm={rotate}
      />
    </Drawer>
  );
}

type MapRow = { externalCode: string; productId: string; variantId: string };

function MappingDrawer({
  channel,
  manage,
  onClose,
  onSaved,
}: {
  channel: DeliveryChannelView;
  manage: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const existing = useApi<DeliveryMappingRow[]>(`/delivery/channels/${channel.id}/mappings`);
  const { products } = useMenuProducts(channel.branch.id);
  const [rows, setRows] = useState<MapRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const current: MapRow[] =
    rows ??
    (existing.data ?? []).map((m) => ({
      externalCode: m.externalCode,
      productId: m.product.id,
      variantId: m.variant?.id ?? '',
    }));
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const loadMenu = async () => {
    setLoadingMenu(true);
    try {
      const items = await api<PlatformMenuItem[]>(`/delivery/channels/${channel.id}/platform-menu`);
      setNames(Object.fromEntries(items.map((i) => [i.code, i.name])));
      // Same name on both sides → suggested; staff still review and save.
      const norm = (x: string) => x.trim().toLocaleLowerCase('tr');
      const added = items
        .filter((i) => !current.some((r) => r.externalCode === i.code))
        .map((i) => ({
          externalCode: i.code,
          productId: products.find((p) => norm(p.name) === norm(i.name))?.id ?? '',
          variantId: '',
        }));
      setRows([...current, ...added]);
      toast.success(`${added.length} ürün eklendi. Eşleştirip kaydedin.`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoadingMenu(false);
    }
  };
  const update = (i: number, patch: Partial<MapRow>) =>
    setRows(current.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      await api(`/delivery/channels/${channel.id}/mappings`, {
        method: 'PUT',
        body: {
          rows: current
            // Platform products nobody mapped yet are left out.
            .filter((r) => r.productId || (r.externalCode.trim() && !names[r.externalCode]))
            .map((r) => ({
              externalCode: r.externalCode.trim(),
              productId: r.productId,
              variantId: r.variantId || null,
            })),
        },
      });
      toast.success('Eşleştirme kaydedildi.');
      onSaved();
      onClose();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Drawer
      open
      onClose={onClose}
      title="Ürün eşleştirme"
      description={`${PROVIDER_LABELS[channel.provider]} menüsündeki ürün kodlarını kendi menünüzle eşleştirin. Eşleşmeyen ürün içeren sipariş alınmaz ve size bildirilir.`}
      footer={
        manage ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button loading={busy} onClick={save}>
              Kaydet
            </Button>
          </>
        ) : undefined
      }
    >
      {existing.error ? (
        <ErrorState message={existing.error.message} onRetry={existing.reload} />
      ) : !existing.data ? (
        <LoadingRows rows={4} />
      ) : (
        <div className="grid gap-3">
          {manage && channel.hasCredentials && ['trendyol', 'getir'].includes(channel.provider) ? (
            <div>
              <Button size="sm" variant="secondary" loading={loadingMenu} onClick={loadMenu}>
                Platform menüsünü getir
              </Button>
            </div>
          ) : null}
          {current.length === 0 ? (
            <p className="text-sm text-muted">Henüz eşleştirme yok.</p>
          ) : null}
          {current.map((r, i) => {
            const p = products.find((x) => x.id === r.productId);
            const err =
              errors[`rows.${i}.productId`] ??
              errors[`rows.${i}.variantId`] ??
              errors[`rows.${i}.externalCode`];
            return (
              <div key={i} className="grid gap-2 rounded-xl border border-border p-3">
                {names[r.externalCode] ? (
                  <p className="text-sm font-medium">{names[r.externalCode]}</p>
                ) : null}
                <div className="flex gap-2">
                  <Input
                    aria-label="Platform ürün kodu"
                    placeholder="Platform ürün kodu"
                    disabled={!manage}
                    value={r.externalCode}
                    onChange={(e) => update(i, { externalCode: e.target.value })}
                  />
                  {manage ? (
                    <Button
                      variant="ghost"
                      aria-label="Satırı kaldır"
                      icon={<Trash2 className="size-4" aria-hidden />}
                      onClick={() => setRows(current.filter((_, j) => j !== i))}
                    />
                  ) : null}
                </div>
                <Select
                  aria-label="Menü ürünü"
                  disabled={!manage}
                  value={r.productId}
                  onChange={(e) => update(i, { productId: e.target.value, variantId: '' })}
                >
                  <option value="">Menü ürünü seçin</option>
                  {products.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </Select>
                {p?.hasVariants ? (
                  <VariantSelect
                    productId={p.id}
                    value={r.variantId}
                    onChange={(v) => update(i, { variantId: v })}
                  />
                ) : null}
                {err ? <p className="text-xs text-danger">{err}</p> : null}
              </div>
            );
          })}
          {errors.rows ? <p className="text-xs text-danger">{errors.rows}</p> : null}
          {manage ? (
            <div>
              <Button
                size="sm"
                variant="secondary"
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() =>
                  setRows([...current, { externalCode: '', productId: '', variantId: '' }])
                }
              >
                Satır ekle
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Drawer>
  );
}
