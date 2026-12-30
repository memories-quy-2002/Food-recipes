import { SavedPlanningRepository } from './saved-planning.repository';

describe('SavedPlanningRepository recipe visibility', () => {
  it('only saves currently visible recipes from the owned personal plan', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const repository = new SavedPlanningRepository(prisma as never);

    await repository.listPlanItemsForTemplate(7, 4);

    const query = prisma.$queryRaw.mock.calls[0][0].sql;
    expect(query).toMatch(/p\.user_id =/);
    expect(query).toMatch(/r\.status = 'published' OR r\.user_id =/);
  });
  it('scopes the target plan lock and every template write to the owner and visible recipe', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ plan_id: 4 }]),
      $executeRaw: jest.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(0),
    };
    const repository = new SavedPlanningRepository({
      $transaction: async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx),
    } as never);

    await expect(repository.createPlanItemsFromTemplate(7, 4, [
      { recipe_id: 12, date: '2026-08-25', slot: 'dinner', servings: 2 },
      { recipe_id: 19, date: '2026-08-26', slot: 'dinner', servings: 2 },
    ])).resolves.toBe(1);

    expect(tx.$queryRaw.mock.calls[0][0].sql).toMatch(/user_id = .*FOR UPDATE/);
    for (const [query] of tx.$executeRaw.mock.calls) {
      expect(query.sql).toMatch(/p\.user_id =/);
      expect(query.sql).toMatch(/r\.status = 'published' OR r\.user_id =/);
    }
  });

});
