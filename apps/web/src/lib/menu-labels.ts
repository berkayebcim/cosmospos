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
