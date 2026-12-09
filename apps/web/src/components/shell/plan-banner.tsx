'use client';

import Link from 'next/link';
import { Alert } from '../ui/alert';
import { useSession } from '../session/session-provider';

const date = (iso: string) =>
  new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
const daysUntil = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);

/** Subscription state the whole team should know about (expiry, unpaid, trial ending). */
export function PlanBanner() {
  const { me, can } = useSession();
  const plan = me.plan;
  if (!plan) return null;
  const link = can('subscription.view') ? (
    <Link href="/app/subscription" className="font-medium underline underline-offset-2">
      Aboneliği görüntüle
    </Link>
  ) : (
    <span>İşletme sahibinizle görüşün.</span>
  );

  let tone: 'danger' | 'warning' | 'info' | null = null;
  let title = '';
  let text = '';
  if (!plan.usable) {
    tone = 'danger';
    title = plan.status === 'canceled' ? 'Aboneliğiniz sona erdi' : 'Aboneliğinizin süresi doldu';
    text =
      'Mutfak, garson, kasa, stok ve rapor ekranları kapatıldı; menü, masa ve sipariş kayıtlarınız korunuyor.';
  } else if (plan.status === 'past_due') {
    tone = 'warning';
    title = 'Abonelik ödemesi bekleniyor';
    text = 'Ödeme yapılmazsa ek süre sonunda bazı ekranlar kapanacak.';
  } else if (plan.cancelAtPeriodEnd && plan.periodEnd) {
    tone = 'info';
    title = `Aboneliğiniz ${date(plan.periodEnd)} tarihinde sona erecek`;
    text = 'Yenilemeyi abonelik sayfasından yeniden açabilirsiniz.';
  } else if (plan.status === 'trialing' && plan.trialEndsAt && daysUntil(plan.trialEndsAt) <= 7) {
    const d = Math.max(0, daysUntil(plan.trialEndsAt));
    tone = 'info';
    title = d === 0 ? 'Deneme süreniz bugün bitiyor' : `Deneme sürenizin bitmesine ${d} gün kaldı`;
    text = 'Kesintisiz kullanım için paketinizi seçin.';
  }
  if (!tone) return null;
  return (
    <div className="mb-6">
      <Alert tone={tone} title={title}>
        {text} {link}
      </Alert>
    </div>
  );
}
