import { Inject, Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { BRAND } from '@cosmospos/shared';
import { API_ENV, type ApiEnv } from '../config/env.js';

const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

export interface MailMessage {
  to: string;
  subject: string;
  /** Plain paragraphs; a link, when given, is shown as a button below them. */
  lines: string[];
  link?: { label: string; url: string };
}

/**
 * Outgoing e-mail over any SMTP provider (SMTP_URL). Without one, nothing is sent and callers
 * fall back to showing the link to the person who created it. Sending never fails the
 * request that caused it: the answer says whether the mail went out.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport: Transporter | null;

  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {
    this.transport = env.SMTP_URL
      ? createTransport(env.SMTP_URL, {
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 15_000,
        })
      : null;
  }

  get enabled(): boolean {
    return this.transport !== null;
  }

  async send(message: MailMessage): Promise<boolean> {
    if (!this.transport) return false;
    const text = [
      ...message.lines,
      message.link ? `${message.link.label}: ${message.link.url}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#172B3A">
${message.lines.map((l) => `<p>${escape(l)}</p>`).join('\n')}
${
  message.link
    ? `<p><a href="${escape(message.link.url)}" style="display:inline-block;padding:10px 18px;background:#0F9D83;color:#fff;border-radius:8px;text-decoration:none">${escape(message.link.label)}</a></p>`
    : ''
}
<p style="color:#64748b;font-size:12px">${escape(BRAND.productName)} · ${escape(BRAND.poweredBy)}</p>
</div>`;
    try {
      await this.transport.sendMail({
        from: this.env.MAIL_FROM,
        to: message.to,
        subject: message.subject,
        text,
        html,
      });
      return true;
    } catch (err) {
      // The address and the server's answer only; never the link it carried.
      this.logger.warn(`Mail to ${message.to} failed: ${(err as Error).message}`);
      return false;
    }
  }

  /** Invitation or password reset link. */
  tokenLink(
    to: string,
    type: 'invitation' | 'password_reset',
    url: string,
    expiresAt: string,
  ): Promise<boolean> {
    const until = new Intl.DateTimeFormat('tr-TR', {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: 'Europe/Istanbul',
    }).format(new Date(expiresAt));
    return type === 'invitation'
      ? this.send({
          to,
          subject: `${BRAND.productName} hesabınız hazır`,
          lines: [
            `${BRAND.productName} hesabınız oluşturuldu.`,
            `Aşağıdaki bağlantıyla şifrenizi belirleyip giriş yapabilirsiniz. Bağlantı tek kullanımlıktır ve ${until} tarihine kadar geçerlidir.`,
          ],
          link: { label: 'Hesabımı etkinleştir', url },
        })
      : this.send({
          to,
          subject: `${BRAND.productName} şifre sıfırlama`,
          lines: [
            'Şifrenizi sıfırlamak için bir istek aldık.',
            `Bağlantı tek kullanımlıktır ve ${until} tarihine kadar geçerlidir. İsteği siz yapmadıysanız bu e-postayı yok sayın; şifreniz değişmez.`,
          ],
          link: { label: 'Yeni şifre belirle', url },
        });
  }
}
