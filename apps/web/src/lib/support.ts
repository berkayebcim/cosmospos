import type { SupportAccessView } from '@cosmospos/types';

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary';

export const SUPPORT_STATE: Record<SupportAccessView['state'], { label: string; tone: Tone }> = {
  requested: { label: 'Onay bekliyor', tone: 'warning' },
  active: { label: 'Erişim açık', tone: 'success' },
  expired: { label: 'Süresi doldu', tone: 'neutral' },
  rejected: { label: 'Reddedildi', tone: 'danger' },
  revoked: { label: 'Geri alındı', tone: 'danger' },
  cancelled: { label: 'İptal edildi', tone: 'neutral' },
};
