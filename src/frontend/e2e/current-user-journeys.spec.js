import { test, expect } from "@playwright/test";
import { bootstrapTestAuth } from "./auth-fixtures";

const recipes = [
	{
		recipe_id: 1,
		recipe_name: "Chocolate Banana Bread",
		category_id: 1,
		category_name: "Desserts",
		meal_id: 1,
		meal_name: "Breakfast",
		num_ratings: 12,
		overall_score: 4.8,
		prep_time_minutes: 15,
		cook_time_minutes: 45,
		total_time_minutes: 60,
		user_id: 11,
		recipe_description: "A soft banana bread with chocolate.",
		date_added: null,
		image_url: null,
		ingredients: ["Bananas", "Flour"],
		instructions: ["Mix ingredients", "Bake until done"],
	},
	{
		recipe_id: 2,
		recipe_name: "Chicken Tikka Masala",
		category_id: 2,
		category_name: "Main Course",
		meal_id: 2,
		meal_name: "Dinner",
		num_ratings: 8,
		overall_score: 4.5,
		prep_time_minutes: 20,
		cook_time_minutes: 35,
		total_time_minutes: 55,
		user_id: 12,
		recipe_description: "A warmly spiced chicken dinner.",
		date_added: null,
		image_url: null,
		ingredients: ["Chicken", "Tomato"],
		instructions: ["Season chicken", "Cook until tender"],
	},
];

async function stubRecipeApi(page) {
	await page.route("**/auth/refresh", (route) =>
		route.fulfill({
			status: 401,
			contentType: "application/json",
			body: JSON.stringify({ statusCode: 401, message: "Refresh token is required" }),
		})
	);
	await page.route("**/home-feed*", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({
				personalized: route.request().url().includes("/users/me/"),
				sections: [{ key: "popular", title: "Popular recipes", description: "Fixture feed", recipes }],
			}),
		})
	);
	await page.route("**/recipes**", (route) => {
		const requestUrl = new URL(route.request().url());
		if (!requestUrl.pathname.endsWith("/recipes")) return route.fallback();
		const query = (requestUrl.searchParams.get("q") || "").toLowerCase();
		const limit = Number(requestUrl.searchParams.get("limit")) || 100;
		const matchingRecipes = query
			? recipes.filter((recipe) =>
				[recipe.recipe_name, recipe.recipe_description]
					.some((value) => value.toLowerCase().includes(query))
			)
			: recipes;
		return route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({
				recipes: matchingRecipes,
				pagination: {
					page: 1,
					limit,
					total: matchingRecipes.length,
					totalPages: Math.max(1, Math.ceil(matchingRecipes.length / limit)),
					hasNext: false,
				},
			}),
		});
	});
	await page.route("**/recipes/*", (route) => {
		const id = Number(new URL(route.request().url()).pathname.split("/").pop());
		const recipe = recipes.find((item) => item.recipe_id === id) || recipes[0];
		return route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ recipe }),
		});
	});
	await page.route("**/categories", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ categories: [
				{ id: 1, name: "Desserts" },
				{ id: 2, name: "Main Course" },
			] }),
		})
	);
	await page.route("**/meals", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ meals: [
				{ id: 1, name: "Breakfast" },
				{ id: 2, name: "Dinner" },
			] }),
		})
	);
	await page.route("**/reviews", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ reviews: [] }),
		})
	);
}

async function authenticateAsTestUser(page) {
	// This is a frontend smoke fixture, not an authorization bypass: backend
	// authorization remains covered by the backend contract tests.
	let saved = false;
	await bootstrapTestAuth(page, undefined, "test-memory-current-user-token");
	await page.route("**/users/me/wishlist", (route) => {
		if (route.request().method() === "GET") {
			return route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify({ wishlist: saved ? [{ recipe_id: 1 }] : [] }),
			});
		}
		if (route.request().method() === "POST") {
			saved = true;
			return route.fulfill({
				status: 201,
				contentType: "application/json",
				body: JSON.stringify({ recipe: recipes[0], savedAt: new Date().toISOString() }),
			});
		}
		return route.fallback();
	});
	await page.route("**/users/me/wishlist/1", (route) => {
		if (route.request().method() === "DELETE") {
			saved = false;
			return route.fulfill({ status: 200, body: "{}" });
		}
		return route.fallback();
	});
}

test.beforeEach(async ({ page }) => {
	await stubRecipeApi(page);
});

test("guest searches Home and opens recipe detail", async ({ page }) => {
	await page.goto("/");
	await expect(page.getByRole("heading", { name: "Search the recipe index." })).toBeVisible();
	await page.getByRole("combobox", { name: "Search recipes" }).fill("Chocolate");
	await page.getByText("Chocolate Banana Bread", { exact: true }).first().click();

	await expect(page).toHaveURL(/\/recipe\?id=1/);
	await expect(page.getByRole("main").getByRole("heading", { name: "Chocolate Banana Bread", level: 1 })).toBeVisible();
});

test("Home featured recipe card exposes a focusable link with native Enter navigation", async ({ page }) => {
	await page.goto("/");

	const recipeLink = page.getByRole("region", { name: "Top rated recipes" })
		.getByRole("link", { name: "Chocolate Banana Bread" });
	await expect(recipeLink).toHaveAttribute("href", "/recipe?id=1");
	await recipeLink.focus();
	await expect(recipeLink).toBeFocused();
	await recipeLink.press("Enter");

	await expect(page).toHaveURL(/\/recipe\?id=1$/);
});

test("Home featured mode tabs update copy and selected semantics", async ({ page }) => {
	await page.goto("/");

	const tablist = page.getByRole("tablist");
	const tabs = tablist.getByRole("tab");
	const section = page.locator('section[aria-labelledby="featured-recipes-heading"]');

	await expect(section.getByText("Community favorites", { exact: true })).toBeVisible();
	await expect(section.getByRole("heading", { name: "Top rated recipes" })).toBeVisible();
	await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
	await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "false");
	await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "false");

	await tabs.nth(1).click();
	await expect(section.getByText("Popular with cooks", { exact: true })).toBeVisible();
	await expect(section.getByRole("heading", { name: "Most reviewed recipes" })).toBeVisible();
	await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "false");
	await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");

	await tabs.nth(2).click();
	await expect(section.getByText("Short on time", { exact: true })).toBeVisible();
	await expect(section.getByRole("heading", { name: "Quick meals" })).toBeVisible();
	await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "false");
	await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");
});

test("authenticated Home favorite is a separate keyboard control and stays on Home", async ({ page }) => {
	await authenticateAsTestUser(page);
	await page.goto("/");

	const featured = page.getByRole("region", { name: "Top rated recipes" });
	const recipeLink = featured.getByRole("link", { name: "Chocolate Banana Bread" });
	const favoriteButton = featured.getByRole("button", { name: "Save Chocolate Banana Bread" });

	await expect(recipeLink).toHaveAttribute("href", "/recipe?id=1");
	await favoriteButton.focus();
	await expect(favoriteButton).toBeFocused();
	await favoriteButton.press("Enter");

	await expect(page).toHaveURL(/\/$/);
	await expect(featured.getByRole("button", { name: "Remove Chocolate Banana Bread from saved recipes" })).toBeVisible();
});

test("guest navigates Home search results with accessible keyboard behavior", async ({ page }) => {
	await page.goto("/?q=ch");

	const input = page.getByRole("combobox", { name: "Search recipes" });
	const listbox = page.getByRole("listbox", { name: "Recipe search results" });
	const options = listbox.getByRole("option");

	await expect(input).toHaveAttribute("aria-expanded", "true");
	await expect(input).toHaveAttribute("aria-controls", "recipe-search-results");
	await expect(listbox).toBeVisible();
	await expect(options).toHaveCount(2);
	await expect(options.first()).toHaveAttribute("role", "option");

	await input.focus();
	await input.press("ArrowDown");
	await expect(input).toHaveAttribute(
		"aria-activedescendant",
		"recipe-search-option-0"
	);
	await expect(options.first()).toHaveAttribute("aria-selected", "true");
	await expect(input).toBeFocused();

	await input.press("ArrowUp");
	await expect(input).toHaveAttribute(
		"aria-activedescendant",
		"recipe-search-option-1"
	);
	await expect(input).toBeFocused();
	await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");

	await input.press("ArrowDown");
	await expect(input).toHaveAttribute(
		"aria-activedescendant",
		"recipe-search-option-0"
	);
	await expect(options.first()).toHaveAttribute("aria-selected", "true");
	await expect(options.first()).toHaveAttribute("tabindex", "-1");

	await input.press("Enter");
	await expect(page).toHaveURL(/\/recipe\?id=1$/);
	await expect(page.getByRole("heading", { name: "Chocolate Banana Bread" }).first()).toBeVisible();

	await page.goto("/?q=Chicken");
	const reopenedInput = page.getByRole("combobox", { name: "Search recipes" });
	const reopenedListbox = page.getByRole("listbox", { name: "Recipe search results" });
	await reopenedInput.focus();
	await reopenedInput.press("Escape");
	await expect(reopenedInput).toBeFocused();
	await expect(reopenedInput).toHaveValue("Chicken");
	await expect(reopenedInput).toHaveAttribute("aria-expanded", "false");
	await expect(reopenedListbox).toBeHidden();
	await expect(page).toHaveURL(/\/\?q=Chicken$/);

	await page.goto("/");
	const emptyInput = page.getByRole("combobox", { name: "Search recipes" });
	await emptyInput.fill("does-not-exist");
	const emptyListbox = page.getByRole("listbox", { name: "Recipe search results" });
	await expect(emptyListbox).toHaveAttribute("aria-live", "polite");
	await expect(emptyListbox.getByRole("option")).toHaveText(/No recipe found/);
	await expect(emptyInput).toBeFocused();
	await expect(page).toHaveURL(/\/\?q=does-not-exist$/);
});

test("guest selects a Home category and opens a matching recipe", async ({ page }) => {
	await page.goto("/");
	await page.getByRole("button", { name: /Desserts.*Filter featured recipes/ }).click();
	await page.getByText("Chocolate Banana Bread", { exact: true }).last().click();

	await expect(page).toHaveURL(/\/recipe\?id=1/);
});

test("guest filters and sorts Recipes before opening a result", async ({ page }) => {
	await page.goto("/food");
	await page.getByRole("button", { name: "Desserts" }).click();
	await expect(page).toHaveURL(/categoryId=1/);
	await page.getByRole("combobox", { name: "Sort recipes by" }).selectOption("quickest");
	await page.getByRole("link", { name: "Chocolate Banana Bread" }).click();

	await expect(page).toHaveURL(/\/recipe\?id=1/);
});

test("food listing recipe card exposes the correct href and navigates on Enter", async ({ page }) => {
	await page.goto("/food");

	const recipeLink = page.getByRole("link", { name: "Chocolate Banana Bread" });
	await expect(recipeLink).toHaveAttribute("href", "/recipe?id=1");
	await recipeLink.focus();
	await expect(recipeLink).toBeFocused();
	await recipeLink.press("Enter");

	await expect(page).toHaveURL(/\/recipe\?id=1$/);
});

test("guest Save action redirects from recipe detail to login", async ({ page }) => {
	await page.goto("/recipe?id=1");
	await page.getByRole("button", { name: "Save recipe", exact: true }).click();

	await expect(page).toHaveURL(/\/account\?signup=false$/);
	await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
});

test("leaving Account clears an abandoned save intent before a later login", async ({ page }) => {
	await page.goto("/recipe?id=1");
	await page.getByRole("button", { name: "Save recipe", exact: true }).click();
	await expect(page).toHaveURL(/\/account\?signup=false$/);

	await page.goto("/");
	await page.route("**/auth/login", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ user: { user_id: 7, full_name: "Smoke User" }, token: "test-scoped-login-token" }),
		})
	);
	await page.goto("/account?signup=false");
	await page.getByPlaceholder("you@example.com").fill("cook@example.com");
	await page.getByPlaceholder("Password").fill("password123");
	await page.getByRole("button", { name: "Log in" }).click();

	await expect(page).toHaveURL(/\/$/);
});

test("guest Home Save preserves the query path through login and saves once", async ({ page }) => {
	let saved = false;
	await page.route("**/auth/login", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ user: { user_id: 7, full_name: "Smoke User" }, token: "test-scoped-login-token" }),
		})
	);
	await page.route("**/users/me/wishlist", (route) => {
		if (route.request().method() === "GET") {
			return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ wishlist: saved ? [{ recipe_id: 1 }] : [] }) });
		}
		if (route.request().method() === "POST") saved = true;
		return route.fulfill({ status: 201, body: "{}" });
	});

	await page.goto("/?q=Chocolate");
	await page.getByRole("region", { name: "Top rated recipes" })
		.getByRole("button", { name: "Save Chocolate Banana Bread" }).click();
	await page.getByPlaceholder("you@example.com").fill("cook@example.com");
	await page.getByPlaceholder("Password").fill("password123");
	await page.getByRole("button", { name: "Log in" }).click();

	await expect(page).toHaveURL(/\/\?q=Chocolate$/);
	await expect(page.getByRole("region", { name: "Top rated recipes" })
		.getByRole("button", { name: "Remove Chocolate Banana Bread from saved recipes" })).toBeVisible();
	await expect.poll(() => saved).toBe(true);
});

test("guest Save returns to the same recipe and completes only that save intent", async ({ page }) => {
	let saved = false;
	await page.route("**/auth/login", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({
				user: { user_id: 7, full_name: "Smoke User" },
				token: "test-scoped-login-token",
			}),
		})
	);
	await page.route("**/users/me/wishlist", (route) => {
		if (route.request().method() === "GET") {
			return route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify({ wishlist: saved ? [{ recipe_id: 1 }] : [] }),
			});
		}
		if (route.request().method() === "POST") {
			saved = true;
			return route.fulfill({ status: 201, body: "{}" });
		}
		return route.fallback();
	});

	await page.goto("/recipe?id=1");
	await page.getByRole("button", { name: "Save recipe", exact: true }).click();
	await expect(page).toHaveURL(/\/account\?signup=false$/);

	await page.getByPlaceholder("you@example.com").fill("cook@example.com");
	await page.getByPlaceholder("Password").fill("password123");
	await page.getByRole("button", { name: "Log in" }).click();

	await expect(page).toHaveURL(/\/recipe\?id=1$/);
	await expect(page.getByRole("button", { name: "Remove recipe from saved", exact: true })).toBeVisible();
	await expect.poll(() => saved).toBe(true);
});

test("guest Save does not duplicate an already-saved recipe while wishlist loads", async ({ page }) => {
	let postCount = 0;
	await page.route("**/auth/login", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ user: { user_id: 7, full_name: "Smoke User" }, token: "test-scoped-login-token" }),
		})
	);
	await page.route("**/users/me/wishlist", (route) => {
		if (route.request().method() === "GET") {
			return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ wishlist: [{ recipe_id: 1 }] }) });
		}
		if (route.request().method() === "POST") postCount += 1;
		return route.fulfill({ status: 201, body: "{}" });
	});

	await page.goto("/recipe?id=1");
	await page.getByRole("button", { name: "Save recipe", exact: true }).click();
	await page.getByPlaceholder("you@example.com").fill("cook@example.com");
	await page.getByPlaceholder("Password").fill("password123");
	await page.getByRole("button", { name: "Log in" }).click();

	await expect(page).toHaveURL(/\/recipe\?id=1$/);
	await expect(page.getByRole("button", { name: "Remove recipe from saved", exact: true })).toBeVisible();
	await expect.poll(() => postCount).toBe(0);
});

test("guest Save waits for the recipe wishlist request before consuming the save intent", async ({ page }) => {
	let postCount = 0;
	let releaseWishlist;
	const wishlistReady = new Promise((resolve) => { releaseWishlist = resolve; });
	await page.route("**/auth/login", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ user: { user_id: 7, full_name: "Smoke User" }, token: "test-scoped-login-token" }),
		})
	);
	await page.route("**/users/me/wishlist", async (route) => {
		if (route.request().method() === "GET") {
			await wishlistReady;
			return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ wishlist: [] }) });
		}
		if (route.request().method() === "POST") postCount += 1;
		return route.fulfill({ status: 200, body: "{}" });
	});

	await page.goto("/recipe?id=1");
	await page.getByRole("button", { name: "Save recipe", exact: true }).click();
	await page.getByPlaceholder("you@example.com").fill("cook@example.com");
	await page.getByPlaceholder("Password").fill("password123");
	await page.getByRole("button", { name: "Log in" }).click();
	await expect(page).toHaveURL(/\/recipe\?id=1$/);
	await expect.poll(() => postCount).toBe(0);

	releaseWishlist();
	await expect.poll(() => postCount).toBe(1);
});

test("guest access to Saved and Add Recipe returns to the protected path after login", async ({ page }) => {
	await page.route("**/auth/login", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({
				user: { user_id: 7, full_name: "Smoke User" },
				token: "test-scoped-protected-token",
			}),
		})
	);
	await page.route("**/users/me/wishlist", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ wishlist: [] }),
		})
	);
	await page.route("**/categories", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ categories: [] }),
		})
	);
	await page.route("**/meals", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ meals: [] }),
		})
	);

	await page.goto("/wishlist?sort=recent");
	await expect(page).toHaveURL(/\/account\?signup=false$/);
	await page.getByPlaceholder("you@example.com").fill("cook@example.com");
	await page.getByPlaceholder("Password").fill("password123");
	await page.getByRole("button", { name: "Log in" }).click();
	await expect(page).toHaveURL(/\/wishlist\?sort=recent$/);

	await page.evaluate(() => {
		localStorage.clear();
		sessionStorage.clear();
	});
	await page.goto("/food/add");
	await expect(page).toHaveURL(/\/account\?signup=false$/);
	await page.getByPlaceholder("you@example.com").fill("cook@example.com");
	await page.getByPlaceholder("Password").fill("password123");
	await page.getByRole("button", { name: "Log in" }).click();
	await expect(page).toHaveURL(/\/food\/add$/);
});

test("guest enters, navigates, and exits guided cooking mode", async ({ page }) => {
	await page.goto("/recipe?id=1");
	await expect(page.getByRole("link", { name: "Start cooking" })).toHaveAttribute(
		"href",
		"/recipe/cooking?id=1"
	);

	await page.getByRole("link", { name: "Start cooking" }).click();
	await expect(page).toHaveURL(/\/recipe\/cooking\?id=1$/);
	await expect(page.getByRole("heading", { name: "Chocolate Banana Bread" })).toBeVisible();
	await expect(page.getByText("Step 1 of 2")).toBeVisible();
	await expect(page.getByText("Mix ingredients", { exact: true })).toBeVisible();
	await expect(page.getByRole("button", { name: "Previous step" })).toBeDisabled();

	await page.getByRole("button", { name: "Next step" }).click();
	await expect(page.getByText("Step 2 of 2")).toBeVisible();
	await expect(page.getByText("Bake until done", { exact: true })).toBeVisible();
	await expect(page.getByRole("button", { name: "Next step" })).toBeDisabled();

	await page.getByRole("button", { name: "Previous step" }).focus();
	await page.keyboard.press("ArrowRight");
	await expect(page.getByText("Step 2 of 2")).toBeVisible();
	await page.getByRole("button", { name: "Finish cooking" }).click();
	await expect(page).toHaveURL(/\/recipe\?id=1$/);
	await expect(page.getByRole("heading", { name: "Chocolate Banana Bread" })).toBeVisible();
});

test("authenticated user saves and unsaves a recipe", async ({ page }) => {
	await authenticateAsTestUser(page);
	await page.goto("/recipe?id=1");
	await expect(page).toHaveURL(/\/recipe\?id=1/);
	await expect(
		page.getByRole("heading", { name: "Chocolate Banana Bread" })
	).toBeVisible();

	const favoriteButton = page.getByRole("button", { name: "Save recipe", exact: true });
	await favoriteButton.click();
	await expect(
		page.getByRole("button", { name: "Remove recipe from saved", exact: true })
	).toBeVisible();

	await page.getByRole("button", { name: "Remove recipe from saved", exact: true }).click();
	await expect(
		page.getByRole("button", { name: "Save recipe", exact: true })
	).toBeVisible();
});
