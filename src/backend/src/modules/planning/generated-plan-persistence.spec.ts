import { PlanningRepository } from './planning.repository';

describe('generated plan persistence', () => {
  it('aborts the whole transaction when a later slot loses recipe visibility', async () => {
    const tx = {
      $queryRaw: jest.fn()
        .mockResolvedValueOnce([{ plan_id: 10 }])
        .mockResolvedValueOnce([{ item_id: 41 }])
        .mockResolvedValueOnce([{ item_id: 41, recipe_id: 3 }])
        .mockResolvedValueOnce([]),
    };
    const commit = jest.fn();
    const prisma = {
      $queryRaw: jest.fn(),
      $transaction: async (operation: (client: typeof tx) => Promise<unknown>) => {
        const result = await operation(tx);
        commit();
        return result;
      },
    };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.createGeneratedPlan(7, 'Week', '2026-08-24', '2026-08-30', [
      { recipeId: 3, date: '2026-08-24', slot: 'dinner', servings: 2 },
      { recipeId: 4, date: '2026-08-25', slot: 'dinner', servings: 2 },
    ])).rejects.toMatchObject({ response: { code: 'RECIPE_NOT_FOUND' } });

    expect(commit).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(tx.$queryRaw).toHaveBeenCalledTimes(4);
  });
});
