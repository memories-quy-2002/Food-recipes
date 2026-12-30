import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { recipeVisibility } from '../recipes/recipe-visibility.sql';
import type { WeeklyShoppingLine } from './weekly-shopping.calculator';

@Injectable()
export class WeeklyShoppingWriter {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Preserve manually entered and checked lines. Lock individual ingredient
   * keys in a deterministic order, and make repeated confirmation idempotent.
   */
  async addItems(userId: number, householdId: number | undefined, items: readonly WeeklyShoppingLine[], recipeIds: readonly number[]): Promise<number> {
    const scope = householdId === undefined ? 'personal:' + userId : 'household:' + householdId;
    const sorted = [...items].sort((a, b) =>
      (a.name.trim().toLowerCase() + ':' + a.quantity).localeCompare(b.name.trim().toLowerCase() + ':' + b.quantity));
    return this.prisma.$transaction(async (tx) => {
      const recipes = await tx.$queryRaw<Array<{ recipe_id: number }>>(Prisma.sql`
        SELECT r.recipe_id FROM recipes r
        WHERE r.recipe_id IN (${Prisma.join(recipeIds)})
          AND ${recipeVisibility(householdId === undefined ? userId : undefined)}
        ORDER BY r.recipe_id FOR SHARE OF r
      `);
      if (recipes.length !== recipeIds.length) {
        throw new ConflictException({
          code: 'WEEKLY_SHOPPING_STALE_PREVIEW',
          message: 'The meal plan, pantry, or shopping list changed. Preview again.',
        });
      }

      let added = 0;
      for (const item of sorted) {
        const label = item.name.trim();
        const quantity = item.quantity;
        const lockKey = scope + ':' + label.toLowerCase() + ':' + quantity;
        await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
        const result = await tx.$queryRaw<Array<{ item_id: number }>>(Prisma.sql`
          INSERT INTO shopping_list_items (${householdId === undefined ? Prisma.sql`user_id` : Prisma.sql`household_id`}, label, quantity, source_recipe_id)
          SELECT ${householdId === undefined ? userId : householdId}, ${label}, ${quantity}, ${item.sourceRecipeId}
          WHERE NOT EXISTS (
            SELECT 1 FROM shopping_list_items
            WHERE ${householdId === undefined ? Prisma.sql`user_id = ${userId}` : Prisma.sql`household_id = ${householdId}`}
              AND checked = FALSE
              AND LOWER(TRIM(label)) = LOWER(TRIM(${label}))
              AND COALESCE(quantity, '') = ${quantity}
          )
          ON CONFLICT DO NOTHING
          RETURNING item_id
        `);
        added += result.length;
      }
      return added;
    });
  }
}
