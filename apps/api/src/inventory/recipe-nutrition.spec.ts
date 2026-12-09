import { describe, expect, it } from 'vitest';
import { computeRecipeNutrition, mergeAllergens } from './recipe-nutrition.js';

const full = (kcal: number, protein = 0) => ({
  energyKcal: kcal,
  proteinG: protein,
  carbohydrateG: 0,
  fatG: 0,
  saturatedFatG: 0,
  sugarG: 0,
  fiberG: 0,
  saltG: 0,
});

describe('computeRecipeNutrition', () => {
  it('scales per-100 values by unit and sums the lines', () => {
    const r = computeRecipeNutrition([
      { name: 'Köfte', unit: 'kg', quantity: 0.15, nutrition: full(250, 20) },
      { name: 'Ekmek', unit: 'g', quantity: 80, nutrition: full(265, 9) },
      { name: 'Süt', unit: 'ml', quantity: 50, nutrition: full(60, 3.2) },
    ]);
    expect(r.nutrition.energyKcal).toBe(Math.round(375 + 212 + 30));
    expect(r.nutrition.proteinG).toBe(38.8);
    expect(r.weightG).toBe(280);
    expect(r.missing).toEqual([]);
  });

  it('counts pieces per piece and then reports no weight', () => {
    const r = computeRecipeNutrition([
      { name: 'Yumurta', unit: 'piece', quantity: 2, nutrition: full(70) },
    ]);
    expect(r.nutrition.energyKcal).toBe(140);
    expect(r.weightG).toBeNull();
  });

  it('keeps a nutrient unknown when any line lacks it (no partial sums)', () => {
    const partial = { ...full(100), saltG: null };
    const r = computeRecipeNutrition([
      { name: 'A', unit: 'g', quantity: 100, nutrition: partial },
      { name: 'B', unit: 'g', quantity: 100, nutrition: null },
    ]);
    expect(r.nutrition.energyKcal).toBeNull();
    expect(r.missing).toEqual(['B']);
    const r2 = computeRecipeNutrition([
      { name: 'A', unit: 'g', quantity: 100, nutrition: partial },
    ]);
    expect(r2.nutrition.energyKcal).toBe(100);
    expect(r2.nutrition.saltG).toBeNull();
  });

  it('an empty recipe knows nothing', () => {
    expect(computeRecipeNutrition([]).nutrition.energyKcal).toBeNull();
    expect(computeRecipeNutrition([]).weightG).toBeNull();
  });
});

describe('mergeAllergens', () => {
  it('unions codes and prefers "contains"', () => {
    expect(
      mergeAllergens([
        [{ code: 'gluten', presence: 'may_contain' }],
        [
          { code: 'gluten', presence: 'contains' },
          { code: 'milk', presence: 'may_contain' },
        ],
        [{ code: 'gluten', presence: 'may_contain' }],
      ]),
    ).toEqual([
      { code: 'gluten', presence: 'contains' },
      { code: 'milk', presence: 'may_contain' },
    ]);
  });
});
