import { calculatePantryRecommendation, type PantryRecommendationIngredient } from './pantry-recommendation';

const today = new Date('2026-12-30T00:00:00.000Z');
const pantry = (overrides: Partial<PantryRecommendationIngredient['pantry'][number]> = {}) => ({
  pantryId: 1,
  name: 'flour',
  quantity: 500,
  unit: 'GRAM' as const,
  expiresAt: new Date('2027-01-01T00:00:00.000Z'),
  ...overrides,
});
const ingredient = (overrides: Partial<PantryRecommendationIngredient> = {}): PantryRecommendationIngredient => ({
  ingredientId: 1,
  name: 'Flour',
  quantity: 200,
  unit: 'GRAM',
  pantry: [pantry()],
  ...overrides,
});

describe('calculatePantryRecommendation', () => {
  it('scales quantities, reports shortages, and recognizes compatible units and expiry', () => {
    const result = calculatePantryRecommendation([ingredient()], 4, 2, today);
    expect(result.lines[0]).toMatchObject({ required_quantity: 400, available_quantity: 500, missing_quantity: 0, matched_expiring: true });
    expect(result.missing_count).toBe(0);
    expect(result.matched_expiring_count).toBe(1);
  });

  it('reports the scaled amount still missing when available stock is short', () => {
    const result = calculatePantryRecommendation([ingredient({ pantry: [pantry({ quantity: 100 })] })], 4, 2, today);
    expect(result.lines[0]).toMatchObject({ required_quantity: 400, available_quantity: 100, missing_quantity: 300 });
    expect(result.missing_count).toBe(1);
  });

  it('converts compatible units, but does not compare incompatible units', () => {
    const compatible = calculatePantryRecommendation([
      ingredient({ unit: 'GRAM', pantry: [pantry({ quantity: 0.5, unit: 'KILOGRAM' })] }),
    ], 2, 2, today);
    const incompatible = calculatePantryRecommendation([
      ingredient({ unit: 'GRAM', pantry: [pantry({ quantity: 2, unit: 'LITER' })] }),
    ], 2, 2, today);
    expect(compatible.lines[0].missing_quantity).toBe(0);
    expect(incompatible.lines[0]).toMatchObject({ available_quantity: 0, missing_quantity: 200, matched_expiring: false });
  });

  it('marks quantities unavailable when ingredient or base serving data is invalid', () => {
    const result = calculatePantryRecommendation([
      ingredient({ quantity: 0 }),
      ingredient({ ingredientId: 2, quantity: 200, unit: null }),
    ], 3, 0, today);
    expect(result.lines.map((line) => line.missing_quantity)).toEqual([null, null]);
    expect(result.missing_count).toBe(0);
    expect(result.unknown_count).toBe(2);
  });

  it.each([0, 25, 1.5, Number.NaN])('rejects invalid selected servings (%s)', (servings) => {
    expect(() => calculatePantryRecommendation([ingredient()], servings, 2, today)).toThrow(RangeError);
  });
});
