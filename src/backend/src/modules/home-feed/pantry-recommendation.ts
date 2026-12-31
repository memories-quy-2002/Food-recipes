import {
  convertQuantity,
  normalizeIngredientName,
  type PantryUnit,
} from '../pantry/pantry-inventory';

export type PantryRecommendationIngredient = {
  ingredientId: number;
  name: string;
  quantity: number | null;
  unit: PantryUnit | null;
  pantry: Array<{
    pantryId: number;
    name: string;
    quantity: number;
    unit: PantryUnit;
    expiresAt: Date | null;
  }>;
};

export type PantryRecommendationLine = {
  ingredient_id: number;
  name: string;
  required_quantity: number | null;
  required_unit: PantryUnit | null;
  available_quantity: number;
  missing_quantity: number | null;
  matched_expiring: boolean;
};

export type PantryRecommendationCalculation = {
  lines: PantryRecommendationLine[];
  missing_count: number;
  unknown_count: number;
  matched_expiring_count: number;
  score: number;
};

const round = (value: number): number => Number(value.toFixed(3));

/** Scale structured ingredient amounts and compare only compatible inventory units. */
export function calculatePantryRecommendation(
  ingredients: readonly PantryRecommendationIngredient[],
  servings: number,
  baseServings: number | null,
  today: Date,
): PantryRecommendationCalculation {
  if (!Number.isInteger(servings) || servings < 1 || servings > 24) {
    throw new RangeError('Servings must be an integer from 1 to 24');
  }

  const startOfToday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const soonThrough = new Date(startOfToday);
  soonThrough.setUTCDate(soonThrough.getUTCDate() + 3);
  const validBaseServings = Number.isInteger(baseServings) && Number(baseServings) > 0
    ? Number(baseServings)
    : null;
  const lines = ingredients.map((ingredient): PantryRecommendationLine => {
    const quantityIsValid = ingredient.quantity !== null && Number.isFinite(ingredient.quantity) && ingredient.quantity > 0;
    const canScale = quantityIsValid && ingredient.unit !== null && validBaseServings !== null;
    const requiredQuantity = canScale
      ? round(Number(ingredient.quantity) * servings / validBaseServings)
      : null;
    let availableQuantity = 0;
    if (requiredQuantity !== null && ingredient.unit) {
      for (const item of ingredient.pantry) {
        const pantryName = normalizeIngredientName(item.name);
        if (!pantryName || !normalizeIngredientName(ingredient.name).includes(pantryName)) continue;
        const converted = convertQuantity(item.quantity, item.unit, ingredient.unit);
        if (converted !== null && Number.isFinite(converted) && converted > 0) availableQuantity += converted;
      }
    }
    const missingQuantity = requiredQuantity === null
      ? null
      : round(Math.max(0, requiredQuantity - availableQuantity));
    const matchedExpiring = ingredient.pantry.some((item) => {
      const pantryName = normalizeIngredientName(item.name);
      if (!pantryName || !normalizeIngredientName(ingredient.name).includes(pantryName) || !item.expiresAt || !ingredient.unit) return false;
      if (convertQuantity(item.quantity, item.unit, ingredient.unit) === null) return false;
      const expiry = new Date(item.expiresAt);
      expiry.setUTCHours(0, 0, 0, 0);
      return expiry >= startOfToday && expiry <= soonThrough;
    });
    return {
      ingredient_id: ingredient.ingredientId,
      name: ingredient.name,
      required_quantity: requiredQuantity,
      required_unit: ingredient.unit,
      available_quantity: round(availableQuantity),
      missing_quantity: missingQuantity,
      matched_expiring: matchedExpiring,
    };
  });

  const comparable = lines.filter((line) => line.missing_quantity !== null);
  const missing = comparable.filter((line) => Number(line.missing_quantity) > 0);
  const matchedExpiring = lines.filter((line) => line.matched_expiring).length;
  const coverage = comparable.length ? (comparable.length - missing.length) / comparable.length : 0;
  return {
    lines,
    missing_count: missing.length,
    unknown_count: lines.length - comparable.length,
    matched_expiring_count: matchedExpiring,
    score: round(coverage * 100 + Math.min(matchedExpiring, 10) / 10),
  };
}
