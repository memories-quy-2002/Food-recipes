import { HomeFeedRepository } from './home-feed.repository';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

describe('HomeFeedRepository pantry matching', () => {
  it('loads only published recipes with personal pantry items that expire within three days', async () => {
    const queryRaw = jest.fn().mockResolvedValue([]);
    const repository = new HomeFeedRepository({ $queryRaw: queryRaw } as unknown as PrismaService);

    await repository.listFromPantry(42, 8, 3);

    const query = queryRaw.mock.calls[0][0] as { strings: string[]; values: unknown[] };
    const sql = query.strings.join(' ');
    expect(query.values).toContain(42);
    expect(sql).toContain('candidate_recipes');
    expect(sql).toContain('recipe_nutrition');
    expect(sql).toContain('pantry.user_id =');
    expect(sql).toContain('expiring_pantry.expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE + 3');
    expect(sql).toContain("r.status = 'published'");
  });

  it('returns scaled shortage details for requested servings and keeps the pantry query owner-scoped', async () => {
    const queryRaw = jest.fn().mockResolvedValue([{
      recipe_id: 7, recipe_name: 'Flour soup', recipe_description: null,
      prep_time_minutes: 10, cook_time_minutes: 20, total_time_minutes: 30,
      date_added: null, image_url: null, user_id: 99,
      meal_id: 1, meal_name: 'Dinner', meal_description: null,
      category_id: 1, category_name: 'Soup', overall_score: 4, num_ratings: 1, dietary_tags: [],
      base_servings: 2, ingredient_id: 3, ingredient_name: 'Flour', required_quantity: 200,
      required_unit: 'GRAM', pantry_id: 11, pantry_name: 'Flour', pantry_quantity: 100,
      pantry_unit: 'GRAM', expires_at: new Date(),
    }]);
    const repository = new HomeFeedRepository({ $queryRaw: queryRaw } as unknown as PrismaService);

    const recipes = await repository.listFromPantry(42, 8, 4);

    expect(recipes[0]).toMatchObject({
      recipe_id: 7,
      pantry_servings: 4,
      pantry_missing_count: 1,
      pantry_missing_ingredients: [{ name: 'Flour', quantity: 300, unit: 'GRAM' }],
    });
    const query = queryRaw.mock.calls[0][0] as { strings: string[]; values: unknown[] };
    expect(query.values.filter((value) => value === 42)).toHaveLength(2);
    expect(query.strings.join(' ')).toContain('pantry.user_id =');
  });
});
