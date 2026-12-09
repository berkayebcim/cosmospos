'use client';

import { useState } from 'react';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';

/** Shows single-use recovery codes once, with copy and download. */
export function RecoveryCodes({
  codes,
  onDone,
  doneLabel = 'Devam et',
}: {
  codes: string[];
  onDone: () => void;
  doneLabel?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const text = codes.join('\n');

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([`CosmosPos kurtarma kodları\n\n${text}\n`], { type: 'text/plain' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cosmospos-kurtarma-kodlari.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <Alert tone="warning" title="Bu kodlar yalnızca bir kez gösterilir">
        Telefonunuza erişemezseniz her kod bir kez giriş için kullanılabilir. Güvenli bir yerde
        saklayın.
      </Alert>
      <ol className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-surface-muted p-4 font-mono text-sm tabular-nums">
        {codes.map((c) => (
          <li key={c} className="rounded-md bg-surface px-3 py-2 text-center tracking-wider">
            {c}
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={copy} block>
          {copied ? 'Kopyalandı' : 'Kopyala'}
        </Button>
        <Button variant="secondary" onClick={download} block>
          İndir (.txt)
        </Button>
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          className="mt-0.5 size-4 accent-[var(--orb-primary)]"
        />
        <span>Kurtarma kodlarımı güvenli bir yere kaydettim.</span>
      </label>
      <Button onClick={onDone} disabled={!confirmed} block size="lg">
        {doneLabel}
      </Button>
    </div>
  );
}
