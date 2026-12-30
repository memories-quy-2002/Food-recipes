import { PlanningRepository } from './planning.repository';

describe('PlanningRepository recommendation removal writes', () => {
  it('checks a personal plan recipe against publication or requesting-user ownership', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ recipe_id: 15 }]) };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.canPlanPersonalRecipe(7, 15)).resolves.toBe(true);

    const query = prisma.$queryRaw.mock.calls[0][0].strings.join(' ');
    expect(query).toMatch(/status = 'published' OR user_id =/);
  });

  it('checks a household plan recipe for publication', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.canPlanHouseholdRecipe(15)).resolves.toBe(false);

    const query = prisma.$queryRaw.mock.calls[0][0].strings.join(' ');
    expect(query).toMatch(/status = 'published'/);
  });

  it('filters personal plan inserts to published recipes or the owner’s private recipes', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.addPlanItem(7, 4, 15, '2026-08-02', 'dinner', 2)).resolves.toBeNull();

    const query = prisma.$queryRaw.mock.calls[0][0].strings.join(' ');
    expect(query).toMatch(/r\.status = 'published' OR r\.user_id =/);
    expect(query).toMatch(/p\.user_id =/);
  });

  it('filters household plan inserts to published recipes', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.addPlanItemForHousehold(22, 4, 15, '2026-08-02', 'dinner', 2)).resolves.toBeNull();

    const query = prisma.$queryRaw.mock.calls[0][0].strings.join(' ');
    expect(query).toMatch(/p\.household_id =/);
    expect(query).toMatch(/r\.status = 'published'/);
  });

  it('rechecks personal recipe visibility atomically when replacing a plan item recipe', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ item_id: 9, recipe_id: 15, source_type: 'recipe', planned_date: '2026-08-02', slot: 'dinner', servings: 2 }]),
      $executeRaw: jest.fn().mockResolvedValue(0),
    };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.updatePlanItem(7, 4, 9, 16)).resolves.toBeNull();

    const query = prisma.$executeRaw.mock.calls[0][0].strings.join(' ');
    expect(query).toMatch(/r\.status = 'published' OR r\.user_id =/);
  });

  it('rechecks household recipe visibility atomically when replacing a plan item recipe', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ item_id: 9, recipe_id: 15, source_type: 'recipe', planned_date: '2026-08-02', slot: 'dinner', servings: 2 }]),
      $executeRaw: jest.fn().mockResolvedValue(0),
    };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.updatePlanItemForHousehold(22, 4, 9, 16)).resolves.toBeNull();

    const query = prisma.$executeRaw.mock.calls[0][0].strings.join(' ');
    expect(query).toMatch(/r\.status = 'published'/);
  });

  it('reads a newly reserved personal leftover through the transaction client', async () => {
    const tx = { $queryRaw: jest.fn().mockResolvedValueOnce([{ plan_id: 4 }]).mockResolvedValueOnce([{ item_id: 19 }]).mockResolvedValueOnce([{ item_id: 19, plan_id: 4, recipe_id: 15, recipe_name: 'Soup', source_type: 'leftover', leftover_batch_id: 8, planned_date: '2026-08-31', slot: 'dinner', servings: 2, cooking_status: 'planned', created_at: new Date() }]), $executeRaw: jest.fn() };
    const prisma = { $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)), $queryRaw: jest.fn() };
    const repository = new PlanningRepository(prisma as never);
    await expect(repository.addLeftoverPlanItem(7, 4, { leftoverBatchId: 8, date: '2026-08-31', slot: 'dinner', servings: 2 })).resolves.toEqual(expect.objectContaining({ item_id: 19 }));
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
    expect(tx.$queryRaw.mock.calls[0][0].strings.join(' ')).toMatch(/FROM meal_plans.*FOR UPDATE/is);
  });

  it('restores every uncompleted leftover reservation before deleting a personal plan', async () => {
    const tx = { $queryRaw: jest.fn().mockResolvedValueOnce([{ plan_id: 4 }]).mockResolvedValueOnce([]).mockResolvedValueOnce([{ item_id: 19, source_type: 'leftover', leftover_batch_id: 8, servings: 2 }]), $executeRaw: jest.fn().mockResolvedValue(1) };
    const prisma = { $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)) };
    const repository = new PlanningRepository(prisma as never);
    await expect(repository.deletePlan(7, 4)).resolves.toBe(true);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.$queryRaw.mock.calls[0][0].strings.join(' ')).toMatch(/FROM meal_plans.*FOR UPDATE/is);
  });

  it('checks completion before deleting an item so a nulled FK cannot hide completed cooking', async () => {
    const tx = { $queryRaw: jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ has_history: true }]).mockResolvedValueOnce([{ recipe_id: 15, source_type: 'leftover', leftover_batch_id: 8, servings: 2 }]), $executeRaw: jest.fn().mockResolvedValue(1) };
    const prisma = { $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)) };
    const repository = new PlanningRepository(prisma as never);
    await repository.deletePlanItemAndRecordRemoval(7, 4, 9);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('deletes an owned item and records its recipe in one transaction', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ recipe_id: 15, source_type: 'recipe', leftover_batch_id: null, servings: 1, has_history: false }]).mockResolvedValueOnce([{ recipe_id: 15 }]),
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<boolean>) => callback(tx)),
    };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.deletePlanItemAndRecordRemoval(7, 4, 9)).resolves.toBe(true);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw.mock.calls[2][0].strings.join(' ')).toMatch(/DELETE/);
    expect(tx.$queryRaw.mock.calls[2][0].strings.join(' ')).toMatch(/RETURNING/);
    expect(tx.$executeRaw.mock.calls[0][0].strings.join(' ')).toMatch(/recommendation_meal_plan_removals/);
  });

  it('keeps household deletion scoped to the requested household', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      $executeRaw: jest.fn(),
    };
    const prisma = { $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<boolean>) => callback(tx)) };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.deletePlanItemAndRecordRemovalForHousehold(7, 22, 4, 9)).resolves.toBe(false);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.$queryRaw.mock.calls[1][0].strings.join(' ')).toMatch(/p.household_id/);
  });

  it('locks a personal plan before reserving a leftover', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ plan_id: 4 }]).mockResolvedValueOnce([{ item_id: 19 }]).mockResolvedValueOnce([{ item_id: 19, plan_id: 4, recipe_id: 15, recipe_name: 'Soup', source_type: 'leftover', leftover_batch_id: 8, planned_date: '2026-08-31', slot: 'dinner', servings: 2, cooking_status: 'planned', created_at: new Date() }]),
      $executeRaw: jest.fn(),
    };
    const prisma = { $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)), $queryRaw: jest.fn() };
    const repository = new PlanningRepository(prisma as never);

    await repository.addLeftoverPlanItem(7, 4, { leftoverBatchId: 8, date: '2026-08-31', slot: 'dinner', servings: 2 });

    expect(tx.$queryRaw.mock.calls[0][0].strings.join(' ')).toMatch(/FROM meal_plans.*p\.user_id.*FOR UPDATE/is);
  });

  it('locks a household plan before reserving a leftover', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ plan_id: 4 }]).mockResolvedValueOnce([{ item_id: 19 }]).mockResolvedValueOnce([{ item_id: 19, plan_id: 4, recipe_id: 15, recipe_name: 'Soup', source_type: 'leftover', leftover_batch_id: 8, planned_date: '2026-08-31', slot: 'dinner', servings: 2, cooking_status: 'planned', created_at: new Date() }]),
      $executeRaw: jest.fn(),
    };
    const prisma = { $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)), $queryRaw: jest.fn() };
    const repository = new PlanningRepository(prisma as never);

    await repository.addLeftoverPlanItemForHousehold(22, 4, { leftoverBatchId: 8, date: '2026-08-31', slot: 'dinner', servings: 2 });

    expect(tx.$queryRaw.mock.calls[0][0].strings.join(' ')).toMatch(/FROM meal_plans.*p\.household_id.*FOR UPDATE/is);
  });
});

describe('PlanningRepository shopping-list duplicate prevention', () => {
  const shoppingItem = {
    item_id: 11,
    label: 'rice',
    quantity: '2 kg',
    source_recipe_id: 15,
    source_recipe_name: 'Rice bowl',
    checked: false,
    created_at: new Date(),
    updated_at: new Date(),
  };

  it('returns the existing personal item when an unchecked duplicate races', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ item_id: 11 }]).mockResolvedValueOnce([shoppingItem]),
    };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.addShoppingItem(7, 'rice', '2 kg', 15)).resolves.toEqual(shoppingItem);
    const query = prisma.$queryRaw.mock.calls[0][0].strings.join(' ');
    expect(query).toContain("ON CONFLICT (user_id, LOWER(BTRIM(label::text)), COALESCE(BTRIM(quantity::text), ''::text))");
    expect(query).toContain("WHERE user_id IS NOT NULL AND checked = FALSE");
    expect(query).toContain("DO UPDATE SET updated_at = CURRENT_TIMESTAMP");
  });

  it('returns the existing household item when an unchecked duplicate races', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ item_id: 12 }]).mockResolvedValueOnce([{ ...shoppingItem, item_id: 12, household_id: 22 }]),
    };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.addShoppingItemForHousehold(22, 'rice', '2 kg', 15)).resolves.toMatchObject({ item_id: 12, household_id: 22 });
    const query = prisma.$queryRaw.mock.calls[0][0].strings.join(' ');
    expect(query).toContain("ON CONFLICT (household_id, LOWER(BTRIM(label::text)), COALESCE(BTRIM(quantity::text), ''::text))");
    expect(query).toContain("WHERE household_id IS NOT NULL AND checked = FALSE");
    expect(query).toContain("DO UPDATE SET updated_at = CURRENT_TIMESTAMP");
  });

  it('keeps pantry-aware preparation previews read-only until shopping is confirmed', async () => {
    const prisma = {
      $queryRaw: jest.fn()
        .mockResolvedValueOnce([{ recipe_id: 15, recipe_name: 'Rice bowl', ingredients: ['rice'] }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ servings: 2 }])
        .mockResolvedValueOnce([]),
    };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.prepareRecipeIngredients(7, 15)).resolves.toMatchObject({
      added_shopping_items: 0,
      shopping_list_confirmed: false,
      ingredients: [{ ingredient_name: 'rice', status: 'needs_details' }],
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(4);
    expect(prisma.$queryRaw.mock.calls.map(([query]) => query.strings.join(' ')).join(' ')).not.toMatch(/INSERT INTO shopping_list_items/);
  });
});

describe('PlanningRepository recipe visibility across kitchen reads', () => {
  it('keeps personal plan reads scoped to published or personally owned recipes', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const repository = new PlanningRepository(prisma as never);

    await repository.listPlanItems(7, 4);

    expect(prisma.$queryRaw.mock.calls[0][0].sql).toMatch(/r\.status = 'published' OR r\.user_id =/);
  });

  it('limits household plan reads to recipes that are still published', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const repository = new PlanningRepository(prisma as never);

    await repository.listPlanItemsForHousehold(22, 4);

    expect(prisma.$queryRaw.mock.calls[0][0].sql).toMatch(/r\.status = 'published'/);
  });

  it('allows pantry preparation for published or personally owned recipes', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const repository = new PlanningRepository(prisma as never);

    await repository.prepareRecipeIngredients(7, 15);

    expect(prisma.$queryRaw.mock.calls[0][0].sql).toMatch(/status = 'published' OR (?:r\.)?user_id =/);
  });

  it('limits household recipe imports to published source recipes', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const repository = new PlanningRepository(prisma as never);

    await expect(repository.recipeIngredients(15)).resolves.toBeNull();
    expect(prisma.$queryRaw.mock.calls[0][0].sql).toMatch(/status = 'published'/);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('keeps sourced household shopping rows scoped to still-published recipes', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const repository = new PlanningRepository(prisma as never);

    await repository.listShoppingItemsForHousehold(22);

    expect(prisma.$queryRaw.mock.calls[0][0].sql).toMatch(/source_recipe_id IS NULL OR r\.status = 'published'/);
  });
});
