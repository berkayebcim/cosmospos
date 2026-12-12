import type { DeliveryProvider } from '@cosmospos/types';

export const PROVIDER_LABELS: Record<DeliveryProvider, string> = {
  yemeksepeti: 'Yemeksepeti',
  getir: 'Getir Yemek',
  trendyol: 'Trendyol Yemek',
  migros: 'Migros Yemek',
};

export const PROVIDERS = Object.keys(PROVIDER_LABELS) as DeliveryProvider[];

/** Where the restaurant finds its store id on each platform's own panel. */
export const PROVIDER_HINTS: Record<DeliveryProvider, string> = {
  yemeksepeti: 'Yemeksepeti Partner Portal / Vendor App içindeki restoran (vendor) kodu.',
  getir: 'Getir Yemek restoran panelindeki restoran kimliği.',
  trendyol: 'Trendyol Yemek satıcı panelindeki “Entegrasyon Bilgileri” sekmesi.',
  migros: 'Migros Yemek işletme panelindeki mağaza kodu.',
};

export const CHANNEL_STATUS: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  pending: { label: 'Kurulumda', tone: 'warning' },
  active: { label: 'Açık', tone: 'success' },
  disabled: { label: 'Kapalı', tone: 'neutral' },
  error: { label: 'Hata', tone: 'danger' },
};

export const SYNC_LABELS: Record<string, string> = {
  accept: 'kabul',
  reject: 'ret',
  ready: 'hazır',
  picked_up: 'kurye teslimi',
  delivered: 'teslim edildi',
};

export const PAYMENT_TYPE_LABELS: Record<string, string> = {
  prepaid: 'Ödendi',
  cash: 'Kapıda nakit',
  card: 'Kapıda kart',
  on_delivery: 'Kapıda ödeme',
};
