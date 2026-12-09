'use client';

import { Bike, Check, KeyRound, Link2, Plus, Settings2, Shuffle, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  BranchMenu,
  DeliveryBoard,
  DeliveryBoardOrder,
  DeliveryChannelSecret,
  DeliveryChannelView,
  DeliveryMappingRow,
  DeliveryProvider,
  ProductDetail,
} from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Alert } from '../../../../components/ui/alert';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { CopyField } from '../../../../components/ui/copy-field';
import { FormField, Input, Select, Switch, Textarea } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { ConfirmDialog, Drawer, Modal, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { apiBaseUrl } from '../../../../lib/api';
import {
  CHANNEL_STATUS,
  PROVIDER_HINTS,
  PROVIDER_LABELS,
  PROVIDERS,
  SYNC_LABELS,
} from '../../../../lib/delivery';
import { formatMoney, inputToMinor } from '../../../../lib/money';
import { errorMessage, fieldErrors, qs, useApi } from '../../../../lib/use-api';

const POLL_MS = 15_000;
const NEW: string[] = ['placed', 'pending_acceptance'];
const COOKING: string[] = ['accepted', 'preparing', 'partially_ready'];

const time = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '—';

export default function DeliveryPage() {
  const { can } = useSession();
  const { branches, selected } = useBranches();
  const branchId = selected === 'all' ? undefined : selected;
  const board = useApi<DeliveryBoard>(
    can('order.view') ? `/delivery/board${qs({ branchId })}` : null,
  );
  const { reload } = board;
  const manage = can('delivery.manage');
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<DeliveryChannelSecret | null>(null);
  const [settings, setSettings] = useState<DeliveryChannelView | null>(null);
  const [mapping, setMapping] = useState<DeliveryChannelView | null>(null);
  const [entering, setEntering] = useState<DeliveryChannelView | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [reload]);

  if (!can('order.view')) return <ForbiddenState />;

  const orders = board.data?.orders ?? [];
  const columns = [
    { key: 'new', title: 'Yeni', rows: orders.filter((o) => NEW.includes(o.status)) },
    { key: 'cook', title: 'Hazırlanıyor', rows: orders.filter((o) => COOKING.includes(o.status)) },
    {
      key: 'ready',
      title: 'Kurye bekliyor',
      rows: orders.filter((o) => o.status === 'ready' || o.status === 'picked_up'),
    },
  ];

  return (
    <>
      <PageHeader
        title="Online Siparişler"
        description="Yemeksepeti, Getir Yemek, Trendyol Yemek ve Migros Yemek siparişlerini tek ekrandan kabul edin, mutfağa gönderin ve kuryeye teslim edin."
        actions={
          manage ? (
            <Button
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => setCreating(true)}
            >
              Platform bağla
            </Button>
          ) : null
        }
      />

      <div className="mb-5">
        <Alert tone="info" title="Resmî platform bağlantısı">
          Platformlar sipariş API&apos;lerini yalnızca onaylı entegrasyon ortaklarına açar.
          CosmosPos&apos;nın ortaklık onayı gelene kadar siparişler; imzalı webhook (entegratör
          üzerinden) veya platform tabletindeki siparişin buraya elle girilmesiyle alınır. Kabul,
          ret ve kurye teslimi bildirimleri resmî bağlantı açıldığında platforma otomatik iletilmek
          üzere sırada tutulur.
        </Alert>
      </div>

      {board.error ? (
        <ErrorState message={board.error.message} onRetry={reload} />
      ) : !board.data ? (
        <div className="rounded-card-lg border border-border bg-surface px-6 py-4">
          <LoadingRows rows={6} />
        </div>
      ) : (
        <>
          <section aria-labelledby="channels-h" className="mb-6">
            <h2 id="channels-h" className="mb-3 text-sm font-semibold text-muted">
              Bağlı platformlar
            </h2>
            {board.data.channels.length === 0 ? (
              <div className="rounded-card-lg border border-border bg-surface">
                <EmptyState
                  icon={Link2}
                  title="Henüz platform bağlanmadı"
                  description={
                    manage
                      ? 'Şubenizin platformdaki mağaza kodunu girerek başlayın; ardından platform ürünlerini menünüzle eşleştirin.'
                      : 'Platform bağlamak için işletme sahibine başvurun.'
                  }
                />
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {board.data.channels.map((c) => (
                  <ChannelCard
                    key={c.id}
                    channel={c}
                    manage={manage}
                    canEnter={can('order.create')}
                    onSettings={() => setSettings(c)}
                    onMapping={() => setMapping(c)}
                    onEnter={() => setEntering(c)}
                  />
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="orders-h">
            <h2 id="orders-h" className="mb-3 text-sm font-semibold text-muted">
              Aktif siparişler
            </h2>
            <div className="grid gap-4 lg:grid-cols-3">
              {columns.map((col) => (
                <div
                  key={col.key}
                  className="rounded-card-lg border border-border bg-surface-muted/40 p-3"
                >
                  <div className="mb-3 flex items-center justify-between px-1">
                    <h3 className="font-semibold">{col.title}</h3>
                    <Badge tone={col.key === 'new' && col.rows.length ? 'warning' : 'neutral'}>
                      {col.rows.length}
                    </Badge>
                  </div>
                  <div className="grid gap-3">
                    {col.rows.length === 0 ? (
                      <p className="px-1 py-6 text-center text-sm text-muted">Sipariş yok</p>
                    ) : (
                      col.rows.map((o) => <OrderCard key={o.id} order={o} onChange={reload} />)
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {board.data.recent.length ? (
            <section aria-labelledby="recent-h" className="mt-6">
              <h2 id="recent-h" className="mb-3 text-sm font-semibold text-muted">
                Son 24 saat
              </h2>
              <ul className="divide-y divide-border rounded-card-lg border border-border bg-surface">
                {board.data.recent.map((o) => (
                  <li
                    key={o.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">
                        {PROVIDER_LABELS[o.provider]} #{o.externalOrderId}
                      </span>
                      <span className="text-muted"> · Sipariş {o.orderNumber}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="tabular-nums">{formatMoney(o.totalMinor)}</span>
                      <Badge tone={o.status === 'completed' ? 'success' : 'neutral'}>
                        {o.status === 'completed'
                          ? 'Teslim edildi'
                          : o.status === 'rejected'
                            ? 'Reddedildi'
                            : 'İptal'}
                      </Badge>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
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
          manage={manage}
          onClose={() => setMapping(null)}
          onSaved={() => void reload()}
        />
      ) : null}
      {entering ? (
        <ManualOrderModal
          channel={entering}
          onClose={() => setEntering(null)}
          onCreated={() => {
            setEntering(null);
            void reload();
          }}
        />
      ) : null}
    </>
  );
}

function ChannelCard({
  channel: c,
  manage,
  canEnter,
  onSettings,
  onMapping,
  onEnter,
}: {
  channel: DeliveryChannelView;
  manage: boolean;
  canEnter: boolean;
  onSettings: () => void;
  onMapping: () => void;
  onEnter: () => void;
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
        <dt className="text-muted">Resmî bağlantı</dt>
        <dd className="text-right">{c.officialAdapter ? 'Aktif' : 'Ortaklık onayı bekliyor'}</dd>
      </dl>
      {c.lastError ? (
        <p className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">
          Son hata ({c.lastErrorAt ? new Date(c.lastErrorAt).toLocaleString('tr-TR') : ''}):{' '}
          {c.lastError}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {canEnter && c.status !== 'disabled' ? (
          <Button size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={onEnter}>
            Sipariş gir
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          icon={<Shuffle className="size-4" aria-hidden />}
          onClick={onMapping}
        >
          Ürün eşleştirme
        </Button>
        {manage ? (
          <Button
            size="sm"
            variant="ghost"
            icon={<Settings2 className="size-4" aria-hidden />}
            onClick={onSettings}
          >
            Ayarlar
          </Button>
        ) : null}
      </div>
    </article>
  );
}

function OrderCard({ order: o, onChange }: { order: DeliveryBoardOrder; onChange: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const act = async (path: string, body?: object) => {
    setBusy(true);
    try {
      await api(`/delivery/orders/${o.id}/${path}`, { method: 'POST', body });
      setRejecting(false);
      onChange();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const diff = o.externalTotalMinor !== null && o.externalTotalMinor !== o.totalMinor;
  return (
    <article className="rounded-xl border border-border bg-surface p-3 shadow-sm">
      <header className="flex items-start justify-between gap-2">
        <div>
          <div className="font-semibold">
            {PROVIDER_LABELS[o.provider]} <span className="text-muted">#{o.externalOrderId}</span>
          </div>
          <div className="text-xs text-muted">
            Sipariş {o.orderNumber} · {time(o.createdAt)}
          </div>
        </div>
        <div className="text-right">
          <div className="font-semibold tabular-nums">{formatMoney(o.totalMinor)}</div>
          {diff ? (
            <div
              className="text-xs text-muted"
              title="Platformun müşteriden aldığı tutar (indirim/kampanya farkı olabilir)"
            >
              Platform: {formatMoney(o.externalTotalMinor!)}
            </div>
          ) : null}
        </div>
      </header>
      <ul className="mt-2 space-y-0.5 text-sm">
        {o.items.map((i, idx) => (
          <li key={idx}>
            <span className="font-medium tabular-nums">{i.quantity}×</span> {i.name}
            {i.variant ? <span className="text-muted"> ({i.variant})</span> : null}
          </li>
        ))}
      </ul>
      {o.customerNote ? (
        <p className="mt-2 rounded bg-warning/10 px-2 py-1 text-xs">Not: {o.customerNote}</p>
      ) : null}
      {o.delivery ? (
        <p className="mt-2 text-xs text-muted">
          {[o.delivery.customerName, o.delivery.address].filter(Boolean).join(' · ')}
          {o.delivery.courier
            ? ` · ${o.delivery.courier === 'platform' ? 'Platform kuryesi' : 'Kendi kuryeniz'}`
            : ''}
        </p>
      ) : null}
      {o.pendingSync.length ? (
        <p className="mt-2 text-xs text-muted">
          Platforma iletilecek:{' '}
          {o.pendingSync.map((s) => SYNC_LABELS[s.action] ?? s.action).join(', ')}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {NEW.includes(o.status) ? (
          <>
            <Button
              size="sm"
              loading={busy}
              icon={<Check className="size-4" aria-hidden />}
              onClick={() => act('accept')}
            >
              Kabul et
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<X className="size-4" aria-hidden />}
              onClick={() => setRejecting(true)}
            >
              Reddet
            </Button>
          </>
        ) : o.status === 'ready' ? (
          <Button
            size="sm"
            loading={busy}
            icon={<Bike className="size-4" aria-hidden />}
            onClick={() => act('handoff')}
          >
            Kuryeye teslim edildi
          </Button>
        ) : (
          <>
            <Badge tone="info">Mutfakta</Badge>
            <Button size="sm" variant="ghost" onClick={() => setRejecting(true)}>
              İptal et
            </Button>
          </>
        )}
      </div>
      <ConfirmDialog
        open={rejecting}
        onClose={() => setRejecting(false)}
        title={NEW.includes(o.status) ? 'Sipariş reddedilsin mi?' : 'Sipariş iptal edilsin mi?'}
        description="Mutfak fişleri durdurulur; stoktan düşülen malzemeler geri alınır. Kayıt silinmez."
        confirmLabel={NEW.includes(o.status) ? 'Reddet' : 'İptal et'}
        loading={busy}
        onConfirm={() => act('reject', { reason: reason.trim() })}
      >
        <FormField label="Gerekçe" required>
          <Textarea
            rows={2}
            maxLength={280}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="ör. Ürün tükendi"
          />
        </FormField>
      </ConfirmDialog>
    </article>
  );
}

/** Credential fields the owner copies from the platform's own seller panel. */
function CredentialRows({
  rows,
  onChange,
}: {
  rows: { key: string; value: string }[];
  onChange: (rows: { key: string; value: string }[]) => void;
}) {
  return (
    <div className="grid gap-2">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2">
          <Input
            aria-label="Alan adı"
            placeholder="ör. clientId"
            value={r.key}
            onChange={(e) =>
              onChange(rows.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))
            }
          />
          <Input
            aria-label="Değer"
            type="password"
            autoComplete="off"
            placeholder="değer"
            value={r.value}
            onChange={(e) =>
              onChange(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))
            }
          />
          <Button
            variant="ghost"
            aria-label="Alanı kaldır"
            icon={<Trash2 className="size-4" aria-hidden />}
            onClick={() => onChange(rows.filter((_, j) => j !== i))}
          />
        </div>
      ))}
      <div>
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() => onChange([...rows, { key: '', value: '' }])}
        >
          Alan ekle
        </Button>
      </div>
    </div>
  );
}

const toCredentials = (rows: { key: string; value: string }[]) => {
  const filled = rows.filter((r) => r.key.trim() && r.value.trim());
  return filled.length
    ? Object.fromEntries(filled.map((r) => [r.key.trim(), r.value.trim()]))
    : undefined;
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
  const [creds, setCreds] = useState<{ key: string; value: string }[]>([]);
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
            onChange={(e) => setForm({ ...form, provider: e.target.value as DeliveryProvider })}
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
        <div className="sm:col-span-2">
          <FormField
            label="API bilgileri"
            optional
            hint="Platformun size verdiği kimlik bilgileri. Şifreli saklanır, bir daha gösterilmez. Resmî bağlantı açıldığında kullanılır."
          >
            <CredentialRows rows={creds} onChange={setCreds} />
          </FormField>
        </div>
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
    status: channel.status === 'disabled' ? 'disabled' : 'active',
  });
  const [creds, setCreds] = useState<{ key: string; value: string }[]>([]);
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
          status: form.status,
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
          checked={form.status === 'active'}
          onChange={(v) => setForm({ ...form, status: v ? 'active' : 'disabled' })}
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
          label="API bilgileri"
          hint={
            channel.hasCredentials
              ? 'Kayıtlı bilgiler var. Yeni alan girerseniz tamamı değiştirilir.'
              : 'Kayıtlı bilgi yok.'
          }
        >
          <CredentialRows rows={creds} onChange={setCreds} />
        </FormField>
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

function useMenuProducts(branchId: string) {
  const menu = useApi<BranchMenu>(`/branches/${branchId}/menu`);
  const products = useMemo(
    () =>
      (menu.data?.categories ?? [])
        .flatMap((c) => c.products)
        .filter((p) => p.isActive)
        .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    [menu.data],
  );
  return { menu, products };
}

function VariantSelect({
  productId,
  value,
  onChange,
}: {
  productId: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const detail = useApi<ProductDetail>(`/products/${productId}`);
  return (
    <Select aria-label="Seçenek" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Seçenek</option>
      {(detail.data?.variants ?? [])
        .filter((v) => v.isActive)
        .map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
    </Select>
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
            .filter((r) => r.externalCode.trim() || r.productId)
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

type Line = { productId: string; variantId: string; quantity: string };

function ManualOrderModal({
  channel,
  onClose,
  onCreated,
}: {
  channel: DeliveryChannelView;
  onClose: () => void;
  onCreated: () => void;
}) {
  const toast = useToast();
  const { products } = useMenuProducts(channel.branch.id);
  const [externalOrderId, setExternalOrderId] = useState('');
  const [lines, setLines] = useState<Line[]>([{ productId: '', variantId: '', quantity: '1' }]);
  const [note, setNote] = useState('');
  const [total, setTotal] = useState('');
  const [customer, setCustomer] = useState({ name: '', address: '' });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (i: number, patch: Partial<Line>) =>
    setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      await api(`/delivery/channels/${channel.id}/orders`, {
        method: 'POST',
        body: {
          externalOrderId: externalOrderId.trim(),
          items: lines
            .filter((l) => l.productId)
            .map((l) => ({
              productId: l.productId,
              variantId: l.variantId || null,
              quantity: Math.max(1, Number(l.quantity) || 1),
            })),
          note: note.trim() || null,
          totalMinor: total ? inputToMinor(total) : null,
          delivery:
            customer.name || customer.address
              ? {
                  customerName: customer.name || null,
                  address: customer.address || null,
                  courier: null,
                }
              : null,
        },
      });
      toast.success('Sipariş alındı.');
      onCreated();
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
      size="lg"
      title={`${PROVIDER_LABELS[channel.provider]} siparişi gir`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button loading={busy} onClick={save}>
            Siparişi al
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <p className="text-sm text-muted">
          Platform tabletine düşen siparişi buraya girin; mutfak, stok ve gelir kayıtları normal
          akışla oluşur. Platform sipariş numarası aynı siparişin iki kez girilmesini engeller.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Platform sipariş no" required error={errors.externalOrderId}>
            <Input
              maxLength={120}
              value={externalOrderId}
              onChange={(e) => setExternalOrderId(e.target.value)}
            />
          </FormField>
          <FormField
            label="Platformdaki tutar (₺)"
            optional
            hint="Kampanya/indirim farkını görmek için."
            error={errors.totalMinor}
          >
            <Input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
          </FormField>
        </div>
        <FormField label="Ürünler" required error={errors.items}>
          <div className="grid gap-2">
            {lines.map((l, i) => {
              const p = products.find((x) => x.id === l.productId);
              const err = errors[`items.${i}.productId`] ?? errors[`items.${i}.variantId`];
              return (
                <div key={i} className="grid gap-1">
                  <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                    <Select
                      aria-label="Ürün"
                      value={l.productId}
                      onChange={(e) => set(i, { productId: e.target.value, variantId: '' })}
                    >
                      <option value="">Ürün seçin</option>
                      {products.map((x) => (
                        <option key={x.id} value={x.id} disabled={!x.isAvailable}>
                          {x.name}
                          {x.isAvailable ? '' : ' (satışta değil)'}
                        </option>
                      ))}
                    </Select>
                    {p?.hasVariants ? (
                      <VariantSelect
                        productId={p.id}
                        value={l.variantId}
                        onChange={(v) => set(i, { variantId: v })}
                      />
                    ) : null}
                    <Input
                      aria-label="Adet"
                      inputMode="numeric"
                      className="w-20!"
                      value={l.quantity}
                      onChange={(e) => set(i, { quantity: e.target.value })}
                    />
                    <Button
                      variant="ghost"
                      aria-label="Satırı kaldır"
                      disabled={lines.length === 1}
                      icon={<Trash2 className="size-4" aria-hidden />}
                      onClick={() => setLines(lines.filter((_, j) => j !== i))}
                    />
                  </div>
                  {err ? <p className="text-xs text-danger">{err}</p> : null}
                </div>
              );
            })}
            <div>
              <Button
                size="sm"
                variant="secondary"
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() =>
                  setLines([...lines, { productId: '', variantId: '', quantity: '1' }])
                }
              >
                Ürün ekle
              </Button>
            </div>
          </div>
        </FormField>
        <FormField label="Sipariş notu" optional error={errors.note}>
          <Textarea
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Müşteri adı" optional>
            <Input
              maxLength={120}
              value={customer.name}
              onChange={(e) => setCustomer({ ...customer, name: e.target.value })}
            />
          </FormField>
          <FormField label="Adres" optional>
            <Input
              maxLength={500}
              value={customer.address}
              onChange={(e) => setCustomer({ ...customer, address: e.target.value })}
            />
          </FormField>
        </div>
      </div>
    </Modal>
  );
}
