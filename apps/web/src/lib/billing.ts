import type { Tone } from '../components/ui/badge';

export const SUBSCRIPTION_STATUS_LABELS: Record<string, string> = {
  trialing: 'Deneme',
  active: 'Aktif',
  past_due: 'Ödeme bekleniyor',
  canceled: 'Sona erdi',
  expired: 'Süresi doldu',
};

export const SUBSCRIPTION_STATUS_TONES: Record<string, Tone> = {
  trialing: 'info',
  active: 'success',
  past_due: 'warning',
  canceled: 'neutral',
  expired: 'danger',
};

export const BILLING_CYCLE_LABELS: Record<string, string> = { monthly: 'Aylık', yearly: 'Yıllık' };

export const INVOICE_STATUS_LABELS: Record<string, string> = {
  draft: 'Taslak',
  open: 'Ödenmedi',
  paid: 'Ödendi',
  failed: 'Başarısız',
  void: 'İptal',
  refunded: 'İade edildi',
};

export const INVOICE_STATUS_TONES: Record<string, Tone> = {
  draft: 'neutral',
  open: 'warning',
  paid: 'success',
  failed: 'danger',
  void: 'neutral',
  refunded: 'info',
};

export const INVOICE_METHOD_LABELS: Record<string, string> = {
  bank_transfer: 'Havale / EFT',
  card_manual: 'Kart (elle)',
  cash: 'Nakit',
  other: 'Diğer',
};

export const REQUEST_STATUS_LABELS: Record<string, string> = {
  pending: 'Bekliyor',
  approved: 'Onaylandı',
  rejected: 'Reddedildi',
  cancelled: 'Geri çekildi',
};

export const MODULE_LABELS: Record<string, string> = {
  'module.qr_menu': 'QR menü',
  'module.orders': 'Siparişler',
  'module.kitchen': 'Mutfak ekranı',
  'module.waiter': 'Garson ekranı',
  'module.pos': 'Kasa ve ödemeler',
  'module.stock': 'Stok ve reçeteler',
  'module.reports': 'Raporlar ve giderler',
  'module.integrations': 'Online sipariş platformları',
  'feature.white_label': 'Kendi markanızla (white-label)',
};

export const LIMIT_LABELS: Record<string, string> = {
  'limit.branches': 'Şube',
  'limit.users': 'Kullanıcı',
  'limit.tables': 'Masa',
};

export const formatDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })
    : '—';
