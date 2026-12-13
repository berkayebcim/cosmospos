import { redirect } from 'next/navigation';

/** Online payment moved to Integrations; old bookmarks keep working. */
export default function PaymentSettingsMoved() {
  redirect('/app/integrations/payments');
}
