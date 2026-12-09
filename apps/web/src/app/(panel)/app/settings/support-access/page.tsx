'use client';

import { LifeBuoy, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import type { SupportAccessView } from '@cosmospos/types';
import { useSession } from '../../../../../components/session/session-provider';
import { Alert } from '../../../../../components/ui/alert';
import { Badge } from '../../../../../components/ui/badge';
import { Button } from '../../../../../components/ui/button';
import { FormField, Select, Textarea } from '../../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
} from '../../../../../components/ui/layout';
import { ConfirmDialog, Modal, useToast } from '../../../../../components/ui/overlay';
import { api } from '../../../../../lib/auth-client';
import { formatDateTimeShort, formatRelative } from '../../../../../lib/format';
import { SUPPORT_STATE } from '../../../../../lib/support';
import { errorMessage, useApi } from '../../../../../lib/use-api';

export default function TenantSupportAccessPage() {
  const { can } = useSession();
  const toast = useToast();
  const list = useApi<SupportAccessView[]>(
    can('tenant.settings.manage') ? '/tenant/support-access' : null,
  );
  const [deciding, setDeciding] = useState<SupportAccessView | null>(null);
  const [revoking, setRevoking] = useState<SupportAccessView | null>(null);
  const [busy, setBusy] = useState(false);
  if (!can('tenant.settings.manage')) return <ForbiddenState />;

  const revoke = async () => {
    if (!revoking) return;
    setBusy(true);
    try {
      await api(`/tenant/support-access/${revoking.id}/revoke`, { method: 'POST' });
      toast.success('Destek erişimi hemen sonlandırıldı.');
      setRevoking(null);
      await list.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Alert tone="info" title="Verileriniz sizin onayınız olmadan görüntülenemez">
        CosmosPos destek ekibi işletme verilerinize yalnızca sizin onayladığınız, süresi sınırlı bir
        erişimle bakabilir. Her görüntüleme denetim kayıtlarına yazılır ve erişimi istediğiniz an
        geri alabilirsiniz.
      </Alert>
      <div className="rounded-card-lg border border-border bg-surface shadow-card">
        {list.error ? (
          <ErrorState message={list.error.message} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="px-6 py-4">
            <LoadingRows rows={3} />
          </div>
        ) : list.data.length === 0 ? (
          <EmptyState
            icon={LifeBuoy}
            title="Destek erişim talebi yok"
            description="Destek ekibi erişim istediğinde burada ve bildirimlerinizde görünür."
          />
        ) : (
          <ul className="divide-y divide-border">
            {list.data.map((g) => (
              <li
                key={g.id}
                className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-6"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={SUPPORT_STATE[g.state].tone} dot>
                      {SUPPORT_STATE[g.state].label}
                    </Badge>
                    <span className="text-xs text-muted">
                      {formatDateTimeShort(g.createdAt)} · {g.durationHours} saatlik erişim
                    </span>
                  </div>
                  <p className="text-sm">{g.reason}</p>
                  <p className="text-xs text-muted">
                    {g.state === 'active' && g.expiresAt
                      ? `Bitiş: ${formatDateTimeShort(g.expiresAt)}`
                      : null}
                    {g.lastAccessedAt
                      ? ` · Son görüntüleme ${formatRelative(g.lastAccessedAt)}`
                      : null}
                    {g.decisionNote ? ` · Not: ${g.decisionNote}` : null}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {g.state === 'requested' ? (
                    <Button size="sm" onClick={() => setDeciding(g)}>
                      Talebi incele
                    </Button>
                  ) : null}
                  {g.state === 'active' ? (
                    <Button size="sm" variant="danger" onClick={() => setRevoking(g)}>
                      Erişimi sonlandır
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {deciding ? (
        <DecisionModal
          grant={deciding}
          onClose={() => setDeciding(null)}
          onDone={async (msg) => {
            setDeciding(null);
            toast.success(msg);
            await list.reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        onConfirm={() => void revoke()}
        loading={busy}
        title="Destek erişimi sonlandırılsın mı?"
        confirmLabel="Erişimi sonlandır"
        description="Destek ekibi verilerinize artık erişemez. Gerekirse yeni bir talep oluşturmaları gerekir."
      />
    </div>
  );
}

function DecisionModal({
  grant,
  onClose,
  onDone,
}: {
  grant: SupportAccessView;
  onClose: () => void;
  onDone: (msg: string) => Promise<void>;
}) {
  const [hours, setHours] = useState(grant.durationHours);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const options = [1, 2, 4, 8, 12, 24, 48, 72].filter((h) => h <= grant.durationHours);
  if (!options.includes(grant.durationHours)) options.push(grant.durationHours);

  const decide = async (approve: boolean) => {
    setBusy(approve ? 'approve' : 'reject');
    setError(null);
    try {
      await api(`/tenant/support-access/${grant.id}/decision`, {
        method: 'POST',
        body: { approve, ...(approve ? { durationHours: hours } : {}), note: note.trim() || null },
      });
      await onDone(approve ? `Destek erişimi ${hours} saatliğine açıldı.` : 'Talep reddedildi.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Destek erişim talebi"
      description={`${formatDateTimeShort(grant.createdAt)} tarihinde istendi`}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => void decide(false)}
            loading={busy === 'reject'}
            disabled={busy !== null}
          >
            Reddet
          </Button>
          <Button
            onClick={() => void decide(true)}
            loading={busy === 'approve'}
            disabled={busy !== null}
          >
            {hours} saatliğine onayla
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="rounded-xl border border-border bg-surface-muted/50 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Gerekçe</p>
          <p className="mt-1 text-sm">{grant.reason}</p>
        </div>
        <div className="flex gap-3 rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <p>
            Onay süresince destek ekibi şube, kullanıcı ve denetim özetlerini salt okunur görebilir;
            hiçbir değişiklik yapamaz.
          </p>
        </div>
        <FormField label="Erişim süresi" hint="İstenen süreyi kısaltabilirsiniz, uzatamazsınız.">
          <Select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            {options
              .sort((a, b) => a - b)
              .map((h) => (
                <option key={h} value={h}>
                  {h} saat
                </option>
              ))}
          </Select>
        </FormField>
        <FormField label="Not" optional>
          <Textarea
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </FormField>
      </div>
    </Modal>
  );
}
