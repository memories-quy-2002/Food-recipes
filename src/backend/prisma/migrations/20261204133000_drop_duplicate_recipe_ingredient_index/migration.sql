-- Keep recipe_ingredients_recipe_position_idx, the equivalent Prisma-managed
-- index on (recipe_id, position). This does not remove the unique constraint.
DROP INDEX IF EXISTS "recipe_ingredients_recipe_idx";
