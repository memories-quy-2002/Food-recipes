import { HomeFeedRepository } from './home-feed.repository';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

describe('HomeFeedRepository pantry matching', () => {
  it('counts structured ingredients only when expiring personal stock covers the recipe quantity in a compatible unit', async () => {
    const queryRaw = jest.fn().mockResolvedValue([]);
    const repository = new HomeFeedRepository({ $queryRaw: queryRaw } as unknown as PrismaService);

    await repository.listFromPantry(42, 8);

    const query = queryRaw.mock.calls[0][0] as { strings: string[]; values: unknown[] };
    const sql = query.strings.join(' ');
    expect(query.values).toContain(42);
    expect(sql).toContain('COUNT(DISTINCT structured_ingredient.ingredient_id)');
    expect(sql).toContain('pantry.user_id =');
    expect(sql).toContain('pantry.expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE + 3');
    expect(sql).toContain('structured_ingredient.quantity > 0');
    expect(sql).toContain("structured_ingredient.unit = 'GRAM' AND pantry.unit = 'KILOGRAM'");
    expect(sql).toContain("structured_ingredient.unit = 'MILLILITER' AND pantry.unit = 'LITER'");
    expect(sql).toContain('ELSE FALSE');
  });
});
