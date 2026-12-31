import { Prisma } from '../src/generated/prisma/client';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { HomeFeedRepository } from '../src/modules/home-feed/home-feed.repository';

const databaseUrl = process.env.FOOD_RECIPES_POSTGRES_TEST_URL ?? process.env.DATABASE_URL;
const shouldRunAgainstPostgres = (() => {
	if (!databaseUrl) return false;
	try {
		const parsed = new URL(databaseUrl);
		return ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname) && parsed.pathname.toLowerCase().includes('test');
	} catch {
		return false;
	}
})();

const suite = shouldRunAgainstPostgres ? describe : describe.skip;
type RecipeFixture = { id: number; name: string };

suite('PostgreSQL pantry recommendations', () => {
	let prisma: PrismaService;
	let repository: HomeFeedRepository;
	const recipeIds: number[] = [];
	const pantryIds: number[] = [];
	const userIds: number[] = [];
	const categoryIds: number[] = [];
	const mealIds: number[] = [];
	const testTag = `pantry-recommendations-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
	const originalDatabaseUrl = process.env.DATABASE_URL;

	beforeAll(async () => {
		if (!databaseUrl) throw new Error('Set a loopback PostgreSQL test DATABASE_URL to run pantry recommendation integration tests.');
		process.env.DATABASE_URL = databaseUrl;
		prisma = new PrismaService();
		repository = new HomeFeedRepository(prisma);
		await prisma.$queryRaw(Prisma.sql`SELECT 1 FROM pantry_items LIMIT 1`);
	});

	afterAll(async () => {
		if (prisma) {
			for (const recipeId of recipeIds) await prisma.$executeRaw(Prisma.sql`DELETE FROM recipes WHERE recipe_id = ${recipeId}`);
			for (const pantryId of pantryIds) await prisma.$executeRaw(Prisma.sql`DELETE FROM pantry_items WHERE pantry_id = ${pantryId}`);
			for (const userId of userIds) await prisma.$executeRaw(Prisma.sql`DELETE FROM accounts WHERE user_id = ${userId}`);
			for (const categoryId of categoryIds) await prisma.$executeRaw(Prisma.sql`DELETE FROM categories WHERE category_id = ${categoryId}`);
			for (const mealId of mealIds) await prisma.$executeRaw(Prisma.sql`DELETE FROM meals WHERE meal_id = ${mealId}`);
			await prisma.$disconnect();
		}
		if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
		else process.env.DATABASE_URL = originalDatabaseUrl;
	});

	const createUser = async (label: string): Promise<number> => {
		const rows = await prisma.$queryRaw<{ user_id: number }[]>(Prisma.sql`
			INSERT INTO accounts (full_name, password, email, created_on)
			VALUES (${label}, 'not-a-login-password', ${`${testTag}-${label}@example.test`}, CURRENT_TIMESTAMP)
			RETURNING user_id
		`);
		const userId = Number(rows[0].user_id);
		userIds.push(userId);
		return userId;
	};

	const createRecipe = async (userId: number, name: string, ingredient: string, quantity: number, unit: string, status = 'published'): Promise<RecipeFixture> => {
		const rows = await prisma.$queryRaw<{ recipe_id: number }[]>(Prisma.sql`
			INSERT INTO recipes (recipe_name, meal_id, category_id, prep_time, cook_time, prep_time_minutes, cook_time_minutes, user_id, ingredients, instructions, status)
			VALUES (${name}, ${mealIds[0]}, ${categoryIds[0]}, INTERVAL '1 minute', INTERVAL '1 minute', 1, 1, ${userId}, ARRAY[${ingredient}], ARRAY['Cook'], ${status})
			RETURNING recipe_id
		`);
		const recipeId = Number(rows[0].recipe_id);
		recipeIds.push(recipeId);
		await prisma.$executeRaw(Prisma.sql`
			INSERT INTO recipe_ingredients (recipe_id, position, name, quantity, unit)
			VALUES (${recipeId}, 1, ${ingredient}, ${quantity}, ${unit})
		`);
		await prisma.$executeRaw(Prisma.sql`
			INSERT INTO recipe_nutrition (recipe_id, servings, source)
			VALUES (${recipeId}, 2, 'provided_by_author')
		`);
		return { id: recipeId, name };
	};

	const createPantryItem = async (userId: number, name: string, quantity: number, unit: string, expiryDays: number): Promise<void> => {
		const rows = await prisma.$queryRaw<{ pantry_id: number }[]>(Prisma.sql`
			INSERT INTO pantry_items (user_id, name, have, quantity, unit, expires_at)
			VALUES (${userId}, ${name}, TRUE, ${quantity}, ${unit}, CURRENT_DATE + CAST(${expiryDays} AS INTEGER))
			RETURNING pantry_id
		`);
		pantryIds.push(Number(rows[0].pantry_id));
	};

	it('scales ingredient needs by servings while enforcing expiry, published visibility, and caller-owned pantry', async () => {
		const ownerId = await createUser('owner');
		const otherUserId = await createUser('other');
		const categories = await prisma.$queryRaw<{ category_id: number }[]>(Prisma.sql`
			INSERT INTO categories (category_name) VALUES (${`${testTag} category`}) RETURNING category_id
		`);
		categoryIds.push(Number(categories[0].category_id));
		const meals = await prisma.$queryRaw<{ meal_id: number }[]>(Prisma.sql`
			INSERT INTO meals (meal_name, meal_description) VALUES (${`${testTag} meal`}, 'Pantry recommendation fixture') RETURNING meal_id
		`);
		mealIds.push(Number(meals[0].meal_id));

		await createPantryItem(ownerId, `${testTag} rice`, 2, 'KILOGRAM', 2);
		await createPantryItem(ownerId, `${testTag} milk`, 500, 'MILLILITER', 1);
		await createPantryItem(ownerId, `${testTag} beans`, 5, 'PIECE', -1);
		await createPantryItem(otherUserId, `${testTag} tomato`, 5, 'PIECE', 1);

		const enoughSameUnit = await createRecipe(ownerId, `${testTag} same unit`, `${testTag} rice`, 1, 'KILOGRAM');
		const enoughConvertedUnit = await createRecipe(ownerId, `${testTag} converted unit`, `${testTag} rice`, 1500, 'GRAM');
		const insufficientStock = await createRecipe(ownerId, `${testTag} insufficient`, `${testTag} milk`, 1, 'LITER');
		const expiredStock = await createRecipe(ownerId, `${testTag} expired`, `${testTag} beans`, 1, 'PIECE');
		const otherUsersStock = await createRecipe(otherUserId, `${testTag} private stock`, `${testTag} tomato`, 1, 'PIECE');
		const unpublished = await createRecipe(ownerId, `${testTag} unpublished`, `${testTag} rice`, 1, 'KILOGRAM', 'draft');

		const ownerResults = await repository.listFromPantry(ownerId, 20, 4);
		const ownerRecipeIds = ownerResults.map((recipe) => recipe.recipe_id);
		expect(ownerRecipeIds).toContain(enoughSameUnit.id);
		expect(ownerRecipeIds).toContain(enoughConvertedUnit.id);
		expect(ownerRecipeIds).toContain(insufficientStock.id);
		expect(ownerRecipeIds).not.toContain(expiredStock.id);
		expect(ownerRecipeIds).not.toContain(otherUsersStock.id);
		expect(ownerRecipeIds).not.toContain(unpublished.id);

		const sameUnitResult = ownerResults.find((recipe) => recipe.recipe_id === enoughSameUnit.id);
		expect(sameUnitResult?.pantry_match_count).toBe(1);
		expect(sameUnitResult?.pantry_missing_count).toBe(0);
		const convertedResult = ownerResults.find((recipe) => recipe.recipe_id === enoughConvertedUnit.id);
		expect(convertedResult?.pantry_match_count).toBe(0);
		expect(convertedResult?.pantry_missing_ingredients).toEqual([{ name: `${testTag} rice`, quantity: 1000, unit: 'GRAM' }]);
		const milkResult = ownerResults.find((recipe) => recipe.recipe_id === insufficientStock.id);
		expect(milkResult?.pantry_missing_ingredients).toEqual([{ name: `${testTag} milk`, quantity: 1500, unit: 'LITER' }]);
		expect(ownerResults.every((recipe) => recipe.pantry_servings === 4)).toBe(true);

		const otherUserResults = await repository.listFromPantry(otherUserId, 20);
		expect(otherUserResults.map((recipe) => recipe.recipe_id)).toContain(otherUsersStock.id);
		expect(otherUserResults.map((recipe) => recipe.recipe_id)).not.toContain(enoughSameUnit.id);
	});
});
