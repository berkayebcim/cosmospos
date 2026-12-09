'use client';

import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import type { MfaEnrollmentStart } from '@cosmospos/types';
import { Spinner } from '../ui/spinner';

/** QR code (rendered locally, never sent to a third party) plus manual key. */
export function TotpSetup({ enrollment }: { enrollment: MfaEnrollmentStart }) {
  const [qr, setQr] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(enrollment.otpauthUri, {
      margin: 1,
      width: 360,
      errorCorrectionLevel: 'M',
    }).then((url) => active && setQr(url));
    return () => {
      active = false;
    };
  }, [enrollment.otpauthUri]);

  const grouped = enrollment.secret.match(/.{1,4}/g)?.join(' ') ?? enrollment.secret;

  return (
    <div className="space-y-4">
      <ol className="space-y-1.5 text-sm text-muted">
        <li>
          1. Telefonunuzda bir authenticator uygulaması açın (Google Authenticator, Microsoft
          Authenticator, 1Password vb.).
        </li>
        <li>2. Aşağıdaki QR kodu okutun.</li>
        <li>3. Uygulamanın gösterdiği 6 haneli kodu girin.</li>
      </ol>
      <div className="grid place-items-center rounded-xl border border-border bg-white p-4">
        {qr ? (
          <img src={qr} alt="Authenticator kurulum QR kodu" className="size-44" />
        ) : (
          <div className="grid size-44 place-items-center text-[#0a0a0a]">
            <Spinner label="QR kod hazırlanıyor" />
          </div>
        )}
      </div>
      <div className="text-center">
        {showKey ? (
          <p className="select-all rounded-lg bg-surface-muted px-3 py-2 font-mono text-sm tracking-wider">
            {grouped}
          </p>
        ) : (
          <button
            type="button"
            className="text-sm font-medium text-primary hover:underline"
            onClick={() => setShowKey(true)}
          >
            QR okutamıyor musunuz? Anahtarı elle girin
          </button>
        )}
      </div>
    </div>
  );
}
