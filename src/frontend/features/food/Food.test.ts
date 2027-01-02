import { describe, expect, it } from "vitest";
import { countActiveRecipeFilters, createClearedRecipeDiscoveryFilters, getApiErrorMessage } from "./Food";

describe("getApiErrorMessage", () => {
	it("does not create an error message when the request succeeded", () => {
		expect(getApiErrorMessage(undefined, "Unable to load recipes.")).toBeNull();
		expect(getApiErrorMessage(null, "Unable to load recipes.")).toBeNull();
	});

	it("keeps a useful message when a request actually fails", () => {
		expect(getApiErrorMessage(new Error("Request failed"), "Fallback")).toBe("Request failed");
	});
});

describe("createClearedRecipeDiscoveryFilters", () => {
	it("clears the pantry ingredient constraint along with recipe filters", () => {
		expect(createClearedRecipeDiscoveryFilters()).toEqual({
			q: "",
			categoryId: "",
			mealId: "",
			filter: "",
			pantryIngredient: "",
			page: 1,
		});
	});
});

describe("countActiveRecipeFilters", () => {
	it("counts pantry ingredient constraints for the mobile filter badge", () => {
		expect(countActiveRecipeFilters({
			q: "",
			categoryId: "",
			mealId: "",
			filter: "",
			pantryIngredient: "chickpeas",
			sort: "popular",
			page: 1,
			limit: 12,
		})).toBe(1);
	});
});
