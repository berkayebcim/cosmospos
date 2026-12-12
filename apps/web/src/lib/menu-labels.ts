export const STATION_LABELS: Record<string, string> = {
  hot: 'Sıcak mutfak',
  cold: 'Soğuk mutfak',
  beverage: 'İçecek / bar',
  dessert: 'Tatlı',
  other: 'Diğer',
};

export const STOCK_LABELS: Record<string, string> = {
  in_stock: 'Stokta',
  low: 'Azaldı',
  out_of_stock: 'Tükendi',
};

/** Turkish names for the 14 regulated allergen codes (seeded in the database). */
export const ALLERGEN_PRESENCE_LABELS = {
  contains: 'İçerir',
  may_contain: 'İçerebilir',
} as const;

export const NUTRITION_FIELDS = [
  ['energyKcal', 'Enerji', 'kcal'],
  ['proteinG', 'Protein', 'g'],
  ['carbohydrateG', 'Karbonhidrat', 'g'],
  ['sugarG', 'Şeker', 'g'],
  ['fatG', 'Yağ', 'g'],
  ['saturatedFatG', 'Doymuş yağ', 'g'],
  ['fiberG', 'Lif', 'g'],
  ['saltG', 'Tuz', 'g'],
] as const;
export type NutritionKey = (typeof NUTRITION_FIELDS)[number][0];

export function selectionRule(g: {
  kind: 'add_on' | 'choice';
  minSelect: number;
  maxSelect: number | null;
}): string {
  if (g.kind === 'choice')
    return g.minSelect > 0 ? 'Zorunlu, tek seçim' : 'İsteğe bağlı, tek seçim';
  const max = g.maxSelect === null ? 'sınırsız' : `en fazla ${g.maxSelect}`;
  return g.minSelect > 0 ? `En az ${g.minSelect}, ${max} seçim` : `İsteğe bağlı, ${max} seçim`;
}

export const TABLE_STATUS_LABELS: Record<string, string> = {
  available: 'Boş',
  awaiting_order: 'Sipariş bekliyor',
  preparing: 'Hazırlanıyor',
  awaiting_service: 'Servis bekliyor',
  open_check: 'Hesap açık',
  check_closed: 'Hesap kapandı',
};

/** Tailwind classes per table status (floor plan tiles and legends). */
export const TABLE_STATUS_TONES: Record<string, string> = {
  available: 'border-border bg-surface text-foreground',
  awaiting_order: 'border-info/40 bg-info/10 text-info',
  preparing: 'border-warning/40 bg-warning/10 text-warning',
  awaiting_service: 'border-primary/50 bg-primary/12 text-primary',
  open_check: 'border-danger/40 bg-danger/10 text-danger',
  check_closed: 'border-border bg-surface-muted text-muted',
};

export const ORDER_STATUS_LABELS: Record<string, string> = {
  draft: 'Taslak',
  placed: 'Alındı',
  pending_acceptance: 'Onay bekliyor',
  accepted: 'Onaylandı',
  rejected: 'Reddedildi',
  preparing: 'Hazırlanıyor',
  partially_ready: 'Kısmen hazır',
  ready: 'Hazır',
  picked_up: 'Servise çıktı',
  served: 'Servis edildi',
  cancelled: 'İptal edildi',
  completed: 'Tamamlandı',
};

export const ORDER_STATUS_TONES: Record<
  string,
  'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary'
> = {
  draft: 'neutral',
  placed: 'info',
  pending_acceptance: 'warning',
  accepted: 'info',
  rejected: 'danger',
  preparing: 'info',
  partially_ready: 'primary',
  ready: 'primary',
  picked_up: 'primary',
  served: 'success',
  cancelled: 'neutral',
  completed: 'success',
};

export const ORDER_SOURCE_LABELS: Record<string, string> = {
  qr: 'QR menü',
  waiter: 'Garson',
  pos: 'Kasa',
  yemeksepeti: 'Yemeksepeti',
  getir: 'Getir Yemek',
  trendyol: 'Trendyol Yemek',
  migros: 'Migros Yemek',
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Nakit',
  card_manual: 'Kart (POS cihazı)',
  online: 'Online',
  other: 'Diğer',
};

/** Provider of an online payment (unknown ones show nothing). */
export const PAYMENT_PROVIDER_LABELS: Record<string, string> = {
  iyzico: 'iyzico',
  paytr: 'PayTR',
  yemeksepeti: 'Yemeksepeti',
  getir: 'Getir Yemek',
  trendyol: 'Trendyol Yemek',
  migros: 'Migros Yemek',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pending: 'Bekliyor',
  succeeded: 'Alındı',
  failed: 'Başarısız',
  cancelled: 'İptal',
  partially_refunded: 'Kısmi iade',
  refunded: 'İade edildi',
};

export const CHECK_STATUS_LABELS: Record<string, string> = {
  open: 'Açık',
  partially_paid: 'Kısmen ödendi',
  paid: 'Ödendi',
  closed: 'Kapandı',
  void: 'İptal',
};

export const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  rent: 'Kira',
  utilities: 'Elektrik, su, doğalgaz, internet',
  salary: 'Personel / maaş',
  supplies: 'Sarf malzemesi',
  marketing: 'Reklam ve pazarlama',
  maintenance: 'Bakım ve onarım',
  tax: 'Vergi ve harçlar',
  fees: 'Komisyon ve hizmet bedelleri',
  other: 'Diğer',
};
