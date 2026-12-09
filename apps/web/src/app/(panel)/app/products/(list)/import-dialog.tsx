'use client';

import { FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import type { ProductImportResult } from '@cosmospos/types';
import { Alert } from '../../../../../components/ui/alert';
import { Button } from '../../../../../components/ui/button';
import { Modal } from '../../../../../components/ui/overlay';
import { api } from '../../../../../lib/auth-client';
import { errorMessage } from '../../../../../lib/use-api';

const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Two steps: the file is first checked (nothing written), then applied only if
 * every row is valid. Matching is by "kisa_ad"; base fields and allergens only.
 */
export function ImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (message: string) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ProductImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(dryRun: boolean) {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError('Dosya en fazla 2 MB olabilir.');
      return;
    }
    setError(null);
    setBusy(true);
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await api<ProductImportResult>(`/products/import?dryRun=${dryRun}`, {
        method: 'POST',
        body: form,
      });
      if (!res.dryRun) {
        await onImported(`${res.created} ürün eklendi, ${res.updated} ürün güncellendi.`);
        return;
      }
      setResult(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const errors = result?.rows.filter((r) => r.action === 'error') ?? [];

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="CSV ile ürün içe aktar"
      description="Önce dosya kontrol edilir; hiçbir hata yoksa onayınızla uygulanır."
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </Button>
          {result && result.failed === 0 ? (
            <Button loading={busy} onClick={() => void run(false)}>
              {result.created + result.updated} ürünü uygula
            </Button>
          ) : (
            <Button loading={busy} disabled={!file} onClick={() => void run(true)}>
              Dosyayı kontrol et
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4 text-sm">
        <ul className="list-disc space-y-1 pl-5 text-muted">
          <li>
            Zorunlu sütunlar: <code>kategori</code>, <code>ad</code>, <code>kisa_ad</code>,{' '}
            <code>fiyat</code>, <code>kdv_yuzde</code>, <code>istasyon</code> (sicak, soguk, icecek,
            tatli, diger).
          </li>
          <li>
            İsteğe bağlı: <code>aciklama</code>, <code>gramaj</code>, <code>porsiyon</code>,{' '}
            <code>hazirlama_dk</code>, <code>icindekiler</code>, <code>alerjenler</code> (ör.{' '}
            <code>gluten|milk|sesame?</code> — <code>?</code> &quot;içerebilir&quot; demektir),{' '}
            <code>aktif</code>.
          </li>
          <li>
            Kısa adı mevcut bir ürünle eşleşen satırlar o ürünü günceller; varyant, ekstra, besin
            değeri ve görseller değişmez. En kolay yol önce &quot;Dışa aktar&quot; ile şablon
            almaktır.
          </li>
        </ul>
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border px-4 py-4 hover:bg-surface-muted">
          <FileSpreadsheet className="size-6 text-primary" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{file ? file.name : 'CSV dosyası seçin'}</span>
            <span className="block text-xs text-muted">
              UTF-8 · ; veya , ayraçlı · en fazla 1000 satır
            </span>
          </span>
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setResult(null);
              setError(null);
            }}
          />
        </label>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {result ? (
          result.failed > 0 ? (
            <Alert
              tone="danger"
              title={`${result.failed} satırda hata var — hiçbir değişiklik yapılmadı`}
            >
              <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
                {errors.map((r) => (
                  <li key={r.line}>
                    <strong>Satır {r.line}</strong>
                    {r.slug ? ` (${r.slug})` : ''}: {r.errors.join('; ')}
                  </li>
                ))}
              </ul>
            </Alert>
          ) : (
            <Alert tone="success" title="Dosya geçerli">
              {result.created} yeni ürün eklenecek, {result.updated} ürün güncellenecek.
            </Alert>
          )
        ) : null}
      </div>
    </Modal>
  );
}
