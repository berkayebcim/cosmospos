import type { NutrientValues } from '@cosmospos/types';

export const NUTRIENT_KEYS = [
  'energyKcal',
  'proteinG',
  'carbohydrateG',
  'fatG',
  'saturatedFatG',
  'sugarG',
  'fiberG',
  'saltG',
] as const satisfies readonly (keyof NutrientValues)[];

export interface NutritionLine {
  name: string;
  unit: 'g' | 'kg' | 'ml' | 'l' | 'piece';
  quantity: number;
  /** Per 100 g / 100 ml (per piece for unit = piece); null = never entered. */
  nutrition: NutrientValues | null;
}

/** How many "reference amounts" (100 g / 100 ml / 1 piece) the line uses. */
function factor(unit: NutritionLine['unit'], quantity: number): number {
  switch (unit) {
    case 'g':
    case 'ml':
      return quantity / 100;
    case 'kg':
    case 'l':
      return (quantity * 1000) / 100;
    case 'piece':
      return quantity;
  }
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * Sums a recipe's nutrition for one serving. A nutrient is reported only when
 * every line knows it; otherwise it stays null (unknown), never a partial sum
 * that would understate the label.
 */
export function computeRecipeNutrition(lines: NutritionLine[]): {
  nutrition: NutrientValues;
  missing: string[];
  weightG: number | null;
} {
  const nutrition = {} as NutrientValues;
  for (const key of NUTRIENT_KEYS) {
    let total = 0;
    let known = lines.length > 0;
    for (const l of lines) {
      const v = l.nutrition?.[key];
      if (v === null || v === undefined) {
        known = false;
        break;
      }
      total += v * factor(l.unit, l.quantity);
    }
    nutrition[key] = known ? round(total, key === 'energyKcal' ? 0 : 1) : null;
  }
  const missing = lines.filter((l) => !l.nutrition).map((l) => l.name);
  const weightG =
    lines.length === 0 || lines.some((l) => l.unit === 'piece')
      ? null
      : round(
          lines.reduce(
            (s, l) => s + (l.unit === 'kg' || l.unit === 'l' ? l.quantity * 1000 : l.quantity),
            0,
          ),
          0,
        );
  return { nutrition, missing, weightG };
}

/** "contains" wins over "may_contain" when several items carry the same allergen. */
export function mergeAllergens(
  lists: { code: string; presence: 'contains' | 'may_contain' }[][],
): { code: string; presence: 'contains' | 'may_contain' }[] {
  const out = new Map<string, 'contains' | 'may_contain'>();
  for (const list of lists) {
    for (const a of list) {
      if (out.get(a.code) !== 'contains') out.set(a.code, a.presence);
    }
  }
  return [...out.entries()].map(([code, presence]) => ({ code, presence }));
}
