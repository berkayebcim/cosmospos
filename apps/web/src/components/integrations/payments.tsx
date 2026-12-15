'use client';

import { CreditCard, Landmark, PlugZap, Wallet } from 'lucide-react';
import { useState } from 'react';
import type { PaymentAccountView, PaymentProviderKey, PaymentSettingsView } from '@cosmospos/types';
import { useIntegrationScope } from './scope';
import { Alert } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { CopyField } from '../ui/copy-field';
import { FormField, Input, Switch } from '../ui/form';
import { ErrorState, ForbiddenState, LoadingRows } from '../ui/layout';
import { ConfirmDialog, Modal, useToast } from '../ui/overlay';
import { api } from '../../lib/auth-client';
import { formatDateTimeShort } from '../../lib/format';
import { errorMessage, fieldErrors, useApi } from '../../lib/use-api';

interface ProviderInfo {
  name: string;
  group: 'bank' | 'institution';
  summary: string;
  fields: { key: string; label: string; secret: boolean; optional?: boolean; hint?: string }[];
  keysHint: string;
  /** Only for providers that need our address entered in their own panel. */
  callbackHint?: string;
}

const PROVIDERS: Record<PaymentProviderKey, ProviderInfo> = {
  garanti: {
    name: 'Garanti BBVA',
    group: 'bank',
    summary: 'Müşteri kartını Garanti BBVA’nın ortak ödeme sayfasında, 3D Secure ile girer.',
    fields: [
      { key: 'terminalId', label: 'Terminal no', secret: false },
      { key: 'merchantId', label: 'Üye işyeri no', secret: false },
      { key: 'provisionPassword', label: 'PROVAUT kullanıcı şifresi', secret: true },
      { key: 'storeKey', label: '3D güvenlik anahtarı', secret: true },
      {
        key: 'refundPassword',
        label: 'PROVRFN (iade) kullanıcı şifresi',
        secret: true,
        optional: true,
        hint: 'Boş bırakılırsa iadeler Garanti panelinden yapılır.',
      },
    ],
    keysHint:
      'Garanti BBVA Sanal POS yönetim panelinde tanımlanan terminal bilgileri, kullanıcı şifreleri ve 3D güvenlik anahtarı',
  },
  iyzico: {
    name: 'iyzico',
    group: 'institution',
    summary: 'Müşteri kartını iyzico’nun güvenli ödeme sayfasında girer.',
    fields: [
      { key: 'apiKey', label: 'API anahtarı', secret: false },
      { key: 'secretKey', label: 'Güvenlik anahtarı', secret: true },
    ],
    keysHint: 'iyzico İşyeri Paneli › Ayarlar › Firma Ayarları › API Anahtarları',
    callbackHint:
      'İsteğe bağlı: iyzico panelinde Ayarlar › İşyeri Bildirimleri alanına yazın. Ödeme sonucu bu adres olmadan da doğrulanır.',
  },
  paytr: {
    name: 'PayTR',
    group: 'institution',
    summary: 'Müşteri kartını ödeme sayfamızın içindeki PayTR çerçevesinde girer.',
    fields: [
      { key: 'merchantId', label: 'Mağaza no', secret: false },
      { key: 'merchantKey', label: 'Mağaza parola', secret: true },
      { key: 'merchantSalt', label: 'Mağaza gizli anahtar', secret: true },
    ],
    keysHint: 'PayTR Mağaza Paneli › Destek & Kurulum › Entegrasyon Bilgileri',
    callbackHint:
      'Zorunlu: PayTR Mağaza Paneli › Destek & Kurulum › Ayarlar › Bildirim URL alanına yazın.',
  },
  sipay: {
    name: 'Sipay',
    group: 'institution',
    summary: 'Müşteri kartını Sipay’in güvenli ödeme sayfasında girer.',
    fields: [
      { key: 'appId', label: 'App ID', secret: false },
      { key: 'appSecret', label: 'App Secret', secret: true },
      { key: 'merchantKey', label: 'Merchant Key', secret: true },
    ],
    keysHint:
      'Sipay Üye İşyeri Paneli › Ayarlar › Entegrasyon & API. Sipay, sunucu IP adresinin destek ekibince izinli listeye eklenmesini ister',
  },
};

/** Not connectable yet: shown honestly so nobody thinks they work. */
const PLANNED: { group: 'bank' | 'institution'; names: string; note: string }[] = [
  {
    group: 'bank',
    names: 'İş Bankası, Ziraat Bankası, Halkbank, Akbank, QNB, TEB, ING, Şekerbank, Anadolubank',
    note: 'Payten (NestPay) altyapısı. Bankanın test mağazasıyla doğrulandıktan sonra açılacak.',
  },
  {
    group: 'bank',
    names: 'VakıfBank, Yapı Kredi, Denizbank, Kuveyt Türk, Albaraka, Türkiye Finans',
    note: 'Bankanın ortak ödeme sayfası dokümanı ve test mağazası bekleniyor.',
  },
  {
    group: 'institution',
    names: 'Param, Moka United, Craftgate, Paynet, Lidio',
    note: 'Kuruluşun dokümanı ve test hesabıyla doğrulandıktan sonra açılacak.',
  },
];

const GROUPS = [
  {
    key: 'bank' as const,
    title: 'Bankalar',
    icon: Landmark,
    text: 'Bankanızla yaptığınız sanal POS sözleşmesiyle; para doğrudan banka hesabınıza geçer.',
  },
  {
    key: 'institution' as const,
    title: 'Ödeme kuruluşları',
    icon: Wallet,
    text: 'Kuruluşta açtığınız üye işyeri hesabıyla; ödeme günleri kuruluşla sözleşmenize bağlıdır.',
  },
];

const STATUS: Record<
  PaymentAccountView['status'],
  { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }
> = {
  active: { label: 'Açık', tone: 'success' },
  pending: { label: 'Açılmayı bekliyor', tone: 'warning' },
  disabled: { label: 'Kapalı', tone: 'neutral' },
  error: { label: 'Hata', tone: 'danger' },
};

export default function PaymentIntegrationsPage() {
  const { base, can, platform } = useIntegrationScope();
  const allowed = can('tenant.settings.manage');
  const settings = useApi<PaymentSettingsView>(allowed ? `${base}/payment-accounts` : null);
  const [editing, setEditing] = useState<PaymentProviderKey | null>(null);
  if (!allowed) return <ForbiddenState />;
  if (settings.error) {
    return <ErrorState message={settings.error.message} onRetry={settings.reload} />;
  }
  if (!settings.data) return <LoadingRows rows={4} />;
  const s = settings.data;
  return (
    <div className="space-y-4">
      {platform ? (
        <Alert tone="info" title="Para doğrudan restoranın hesabına geçer">
          Anahtarlar restoranın kendi bankası veya ödeme kuruluşuyla yaptığı sözleşmeye aittir;
          restorandan alınan anahtarları girin. Kart bilgileri CosmosPos’a hiç gelmez; aynı anda tek
          bir hesap açık olur.
        </Alert>
      ) : (
        <Alert tone="info" title="Para doğrudan sizin hesabınıza geçer">
          Müşteriler QR menüden adisyonlarını kartla ödeyebilir. Bunun için bankanızda bir sanal POS
          sözleşmeniz ya da bir ödeme kuruluşunda üye işyeri hesabınız olmalı. Kart bilgileri
          CosmosPos’a hiç gelmez; aynı anda tek bir hesap açık olur. Komisyon ve ödeme günleri
          sözleşmenize bağlıdır.
        </Alert>
      )}
      {!s.publicUrlReady ? (
        <Alert tone="warning" title="Canlı ödeme için HTTPS adresi gerekli">
          Bu kurulum henüz internetten erişilebilen güvenli bir adreste çalışmıyor. Ödeme kuruluşu
          sonucu iletemeyeceği için canlı hesap açılamaz.
        </Alert>
      ) : null}
      {GROUPS.map((g) => (
        <section key={g.key} aria-labelledby={`group-${g.key}`} className="space-y-3">
          <header className="flex items-start gap-3">
            <g.icon className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden />
            <div>
              <h2 id={`group-${g.key}`} className="font-semibold">
                {g.title}
              </h2>
              <p className="text-sm text-muted">{g.text}</p>
            </div>
          </header>
          <div className="grid items-start gap-4 xl:grid-cols-2">
            {(Object.keys(PROVIDERS) as PaymentProviderKey[])
              .filter((p) => PROVIDERS[p].group === g.key)
              .map((p) => (
                <ProviderCard
                  key={p}
                  provider={p}
                  account={s.accounts.find((a) => a.provider === p) ?? null}
                  notificationUrl={s.notificationUrls[p] ?? null}
                  otherActive={s.accounts.some((a) => a.provider !== p && a.status === 'active')}
                  onEdit={() => setEditing(p)}
                  onChange={(next) =>
                    next ? settings.setData(() => next) : void settings.reload()
                  }
                />
              ))}
          </div>
          <ul className="divide-y divide-border rounded-card-lg border border-dashed border-border">
            {PLANNED.filter((p) => p.group === g.key).map((p) => (
              <li key={p.names} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3">
                <Badge>Hazırlanıyor</Badge>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{p.names}</p>
                  <p className="text-xs text-muted">{p.note}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {editing ? (
        <KeysModal
          provider={editing}
          account={s.accounts.find((a) => a.provider === editing) ?? null}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            settings.setData(() => next);
            setEditing(null);
          }}
        />
      ) : null}
    </div>
  );
}

function ProviderCard({
  provider,
  account,
  notificationUrl,
  otherActive,
  onEdit,
  onChange,
}: {
  provider: PaymentProviderKey;
  account: PaymentAccountView | null;
  notificationUrl: string | null;
  otherActive: boolean;
  onEdit: () => void;
  onChange: (next: PaymentSettingsView | null) => void;
}) {
  const { base } = useIntegrationScope();
  const info = PROVIDERS[provider];
  const toast = useToast();
  const [busy, setBusy] = useState<'test' | 'status' | null>(null);
  const [confirm, setConfirm] = useState<'active' | 'disabled' | null>(null);
  const status = account ? STATUS[account.status] : null;

  const test = async () => {
    setBusy('test');
    try {
      const r = await api<{ ok: boolean; message: string }>(
        `${base}/payment-accounts/${provider}/test`,
        {
          method: 'POST',
        },
      );
      (r.ok ? toast.success : toast.error)(r.message);
      onChange(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const setStatus = async (next: 'active' | 'disabled') => {
    setBusy('status');
    try {
      onChange(
        await api<PaymentSettingsView>(`${base}/payment-accounts/${provider}/status`, {
          method: 'POST',
          body: { status: next },
        }),
      );
      toast.success(
        next === 'active' ? `${info.name} ile ödeme açıldı.` : `${info.name} kapatıldı.`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  };

  return (
    <section
      aria-labelledby={`pay-${provider}`}
      className="space-y-4 rounded-card-lg border border-border bg-surface p-6 shadow-card"
    >
      <header className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <CreditCard className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`pay-${provider}`} className="font-semibold">
              {info.name}
            </h2>
            {status ? (
              <Badge tone={status.tone} dot>
                {status.label}
              </Badge>
            ) : (
              <Badge>Bağlı değil</Badge>
            )}
            {account?.isSandbox ? <Badge tone="info">Test ortamı</Badge> : null}
          </div>
          <p className="mt-1 text-sm text-muted">{info.summary}</p>
        </div>
      </header>
      {account?.lastError ? (
        <Alert tone="danger" title="Son deneme başarısız">
          {account.lastError}
        </Alert>
      ) : account?.lastTestedAt ? (
        <p className="text-xs text-muted">
          Son başarılı deneme: {formatDateTimeShort(account.lastTestedAt)}
        </p>
      ) : null}
      {account && notificationUrl && info.callbackHint ? (
        <div className="space-y-1.5">
          <CopyField label="Bildirim adresi" value={notificationUrl} />
          <p className="text-xs text-muted">{info.callbackHint}</p>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={account ? 'secondary' : 'primary'} onClick={onEdit}>
          {account ? 'Anahtarları değiştir' : 'Anahtarları gir'}
        </Button>
        {account ? (
          <Button
            size="sm"
            variant="secondary"
            loading={busy === 'test'}
            icon={<PlugZap className="size-4" aria-hidden />}
            onClick={() => void test()}
          >
            Bağlantıyı dene
          </Button>
        ) : null}
        {account?.status === 'active' ? (
          <Button size="sm" variant="danger" onClick={() => setConfirm('disabled')}>
            Kapat
          </Button>
        ) : account ? (
          <Button size="sm" onClick={() => setConfirm('active')}>
            Ödemeye aç
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && void setStatus(confirm)}
        loading={busy === 'status'}
        tone={confirm === 'active' ? 'primary' : undefined}
        title={
          confirm === 'active'
            ? `${info.name} ile ödeme açılsın mı?`
            : `${info.name} ile ödeme kapatılsın mı?`
        }
        confirmLabel={confirm === 'active' ? 'Aç' : 'Kapat'}
        description={
          confirm === 'active'
            ? `QR menüde “Kartla öde” görünür.${otherActive ? ' Açık olan diğer hesap kapatılır.' : ''}`
            : 'Müşteriler QR menüden kartla ödeyemez. Başlamış ödemeler sonuçlandırılır.'
        }
      />
    </section>
  );
}

function KeysModal({
  provider,
  account,
  onClose,
  onSaved,
}: {
  provider: PaymentProviderKey;
  account: PaymentAccountView | null;
  onClose: () => void;
  onSaved: (next: PaymentSettingsView) => void;
}) {
  const { base } = useIntegrationScope();
  const info = PROVIDERS[provider];
  const toast = useToast();
  const [values, setValues] = useState<Record<string, string>>({});
  const [sandbox, setSandbox] = useState(account?.isSandbox ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const next = await api<PaymentSettingsView>(`${base}/payment-accounts`, {
        method: 'PUT',
        body: {
          provider,
          isSandbox: sandbox,
          credentials: Object.fromEntries(
            info.fields.map((f) => [f.key, (values[f.key] ?? '').trim()]),
          ),
        },
      });
      toast.success('Anahtarlar kaydedildi. Şimdi bağlantıyı deneyin.');
      onSaved(next);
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
      title={`${info.name} anahtarları`}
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
      <div className="grid gap-4">
        <p className="text-sm text-muted">
          Anahtarları buradan alın: {info.keysHint}. Şifreli saklanır ve bir daha gösterilmez.
        </p>
        {info.fields.map((f) => (
          <FormField
            key={f.key}
            label={f.label}
            required={!f.optional}
            hint={f.hint}
            error={errors[`credentials.${f.key}`]}
          >
            <Input
              type={f.secret ? 'password' : 'text'}
              autoComplete="off"
              spellCheck={false}
              value={values[f.key] ?? ''}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
          </FormField>
        ))}
        <Switch
          checked={sandbox}
          onChange={setSandbox}
          label="Bunlar test anahtarları"
          description="Test anahtarlarıyla bağlantı denenebilir; gerçek müşteriden ödeme alınmaz."
        />
        {account?.status === 'active' ? (
          <Alert tone="warning">Yeni anahtarlar kaydedilince ödeme kapanır; yeniden açın.</Alert>
        ) : null}
      </div>
    </Modal>
  );
}
