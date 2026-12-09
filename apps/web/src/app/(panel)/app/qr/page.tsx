'use client';

import { Download, ExternalLink, FileDown, QrCode, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { FloorPlan, TableView } from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Alert } from '../../../../components/ui/alert';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { DataTable } from '../../../../components/ui/data';
import { Checkbox, Select } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingRows,
  PageHeader,
} from '../../../../components/ui/layout';
import { ConfirmDialog, IconButton, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { downloadFile } from '../../../../lib/download';
import { errorMessage, useApi } from '../../../../lib/use-api';

const dateFmt = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });

export default function QrManagementPage() {
  const { can } = useSession();
  const { branches, selected, select } = useBranches();
  const toast = useToast();
  const branchId = selected !== 'all' ? selected : (branches[0]?.id ?? null);
  const allowed = branchId ? can('qr.manage', branchId) : can('qr.manage');
  const plan = useApi<FloorPlan>(allowed && branchId ? `/branches/${branchId}/floor-plan` : null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [rotate, setRotate] = useState<TableView | null>(null);

  const tables = useMemo(() => (plan.data?.tables ?? []).filter((t) => t.isActive), [plan.data]);
  const areaName = useMemo(
    () => new Map((plan.data?.areas ?? []).map((a) => [a.id, a.name])),
    [plan.data],
  );

  if (!allowed) return <ForbiddenState />;

  async function pdf() {
    if (!branchId) return;
    setBusy('pdf');
    try {
      const ids = [...picked].join(',');
      await downloadFile(
        `/branches/${branchId}/qr-sheet.pdf${ids ? `?tableIds=${ids}` : ''}`,
        'masa-qr-kodlari.pdf',
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function png(t: TableView) {
    if (!branchId) return;
    setBusy(`png-${t.id}`);
    try {
      await downloadFile(`/branches/${branchId}/tables/${t.id}/qr.png`, `masa-${t.number}-qr.png`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function doRotate() {
    if (!branchId || !rotate) return;
    setBusy('rotate');
    try {
      await api(`/branches/${branchId}/tables/${rotate.id}/qr/rotate`, { method: 'POST' });
      toast.success(`Masa ${rotate.number} için yeni QR oluşturuldu. Yeni kartı yazdırın.`);
      setRotate(null);
      await plan.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const allPicked = tables.length > 0 && picked.size === tables.length;
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <>
      <PageHeader
        title="QR Yönetimi"
        description="Her masanın kendi QR kodu vardır. Müşteri kodu okutunca o masanın menüsü açılır."
        actions={
          <div className="flex flex-wrap items-center gap-2">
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
            {tables.length > 0 ? (
              <Button
                icon={<FileDown className="size-4" aria-hidden />}
                loading={busy === 'pdf'}
                onClick={() => void pdf()}
              >
                {picked.size > 0 ? `Seçilenleri yazdır (${picked.size})` : 'Tümünü yazdır (PDF)'}
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="mb-5">
        <Alert tone="info">
          PDF, A4 kâğıda sayfa başına 6 masa kartı olarak hazırlanır. Bir kartın kopyalandığından
          şüphelenirseniz o masanın QR kodunu yenileyin; eski kod hemen geçersiz olur.
        </Alert>
      </div>

      <div className="rounded-card-lg border border-border bg-surface">
        {!branchId ? (
          <EmptyState
            icon={QrCode}
            title="Şube yok"
            description="Önce bir şube ve masalar oluşturun."
          />
        ) : plan.error ? (
          <ErrorState message={plan.error.message} onRetry={plan.reload} />
        ) : !plan.data ? (
          <div className="px-6 py-4">
            <LoadingRows rows={6} />
          </div>
        ) : tables.length === 0 ? (
          <EmptyState
            icon={QrCode}
            title="Aktif masa yok"
            description="QR kodları masa eklendiğinde otomatik oluşturulur."
            action={
              <Link href="/app/tables">
                <Button>Masalara git</Button>
              </Link>
            }
          />
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <Checkbox
                label={allPicked ? 'Seçimi kaldır' : 'Tümünü seç'}
                checked={allPicked}
                onChange={(e) =>
                  setPicked(e.target.checked ? new Set(tables.map((t) => t.id)) : new Set())
                }
              />
              <span className="text-sm text-muted">
                {picked.size > 0 ? `${picked.size} masa seçili` : `${tables.length} aktif masa`}
              </span>
            </div>
            <DataTable<TableView>
              caption="Masa QR kodları"
              rows={tables}
              rowKey={(t) => t.id}
              columns={[
                {
                  key: 'table',
                  header: 'Masa',
                  cell: (t) => (
                    <div className="flex items-center gap-3">
                      <Checkbox
                        label={<span className="sr-only">Masa {t.number} seç</span>}
                        checked={picked.has(t.id)}
                        onChange={() => toggle(t.id)}
                      />
                      <div>
                        <div className="font-medium">Masa {t.number}</div>
                        <div className="text-xs text-muted">
                          {[t.name, t.areaId ? areaName.get(t.areaId) : 'Bölümsüz']
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'qr',
                  header: 'QR durumu',
                  cell: (t) =>
                    t.qr ? (
                      <Badge tone="success">Aktif</Badge>
                    ) : (
                      <Badge tone="danger">QR yok</Badge>
                    ),
                },
                {
                  key: 'created',
                  header: 'Oluşturulma',
                  cell: (t) => (t.qr ? dateFmt.format(new Date(t.qr.createdAt)) : '—'),
                  hideOnMobile: true,
                },
              ]}
              rowActions={(t) => (
                <div className="flex justify-end gap-1">
                  {t.qr ? (
                    <>
                      <a
                        href={t.qr.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Masa ${t.number} menüsünü yeni sekmede aç`}
                        className="inline-flex size-10 items-center justify-center rounded-lg text-muted transition hover:bg-surface-muted hover:text-foreground"
                      >
                        <ExternalLink className="size-4" aria-hidden />
                      </a>
                      <IconButton
                        label={`Masa ${t.number} QR PNG indir`}
                        onClick={() => void png(t)}
                        disabled={busy === `png-${t.id}`}
                      >
                        <Download className="size-4" aria-hidden />
                      </IconButton>
                    </>
                  ) : null}
                  <IconButton label={`Masa ${t.number} QR yenile`} onClick={() => setRotate(t)}>
                    <RefreshCw className="size-4" aria-hidden />
                  </IconButton>
                </div>
              )}
            />
          </>
        )}
      </div>

      <ConfirmDialog
        open={rotate !== null}
        onClose={() => setRotate(null)}
        onConfirm={() => void doRotate()}
        title={`Masa ${rotate?.number ?? ''} QR kodu yenilensin mi?`}
        description="Masadaki basılı kart çalışmayı durdurur. Yeni kartı yazdırıp masaya koymanız gerekir."
        confirmLabel="Yenile"
        loading={busy === 'rotate'}
      />
    </>
  );
}
