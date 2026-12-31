import { useState, type ReactElement } from "react";
import { ArrowRight, CalendarDays, ChefHat, Clock3, Heart, Sparkles, Utensils, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import type { HomeFeedSection, HomeFeedSectionKey, RecipeSummary } from "@/shared/api/contracts";
import { useHomeFeedQuery } from "./api/useHomeFeedQuery";
import type { WishlistItem } from "./main/FoodCardList";
import RecipeCard from "@/shared/ui/RecipeCard";
import KitchenCommandCenter from "./KitchenCommandCenter";
import { useDismissRecommendationMutation } from "../recommendations/api/recommendationsQueries";

const HOME_FEED_SECTION_LIMIT = 3;
const HOME_FEED_RECIPE_LIMIT = 4;

const sectionIcons: Record<HomeFeedSectionKey, LucideIcon> = {
	continue: CalendarDays,
	use_soon: Utensils,
	recommended: Sparkles,
	planned: CalendarDays,
	saved: Heart,
	quick: Clock3,
	popular: ChefHat,
};

const getRecommendationReason = (recipe: RecipeSummary): string =>
	recipe.reasons?.find((reason) => reason.trim().length > 0) ??
	"Picked from your kitchen signals.";

const getPantryRelevance = (recipe: RecipeSummary): string => {
	const pantryMatchCount = Number(recipe.pantry_match_count);
	if (!Number.isFinite(pantryMatchCount) || pantryMatchCount < 1) {
		return "No pantry ingredients matched yet";
	}

	return `Uses ${pantryMatchCount} ingredient${pantryMatchCount === 1 ? "" : "s"} from your pantry`;
};

const pantryUnitLabels: Record<string, string> = {
	GRAM: "g", KILOGRAM: "kg", MILLILITER: "ml", LITER: "l",
	TEASPOON: "tsp", TABLESPOON: "tbsp", CUP: "cup", PIECE: "pcs",
};

const getPantryAmountSummary = (recipe: RecipeSummary): string => {
	const missing = Number(recipe.pantry_missing_count ?? 0);
	const unknown = Number(recipe.pantry_unknown_count ?? 0);
	if (missing === 0 && unknown === 0) return "You have enough for this amount.";
	if (missing === 0) return `${unknown} ingredient amount${unknown === 1 ? " is" : "s are"} unavailable`;
	return `${missing} ingredient${missing === 1 ? "" : "s"} still needed${unknown ? ` · ${unknown} amount${unknown === 1 ? "" : "s"} unavailable` : ""}`;
};

type HomeFeedSectionProps = {
	section: HomeFeedSection;
	wishlist: WishlistItem[];
	onClickFavorite: (recipeId: number) => void | Promise<void>;
	onNotInterested?: (recipeId: number) => void;
	notInterestedPending?: boolean;
	servings: number;
	onServingsChange: (servings: number) => void;
};

const HomeFeedSection = ({
	section,
	wishlist,
	onClickFavorite,
	onNotInterested,
	notInterestedPending,
	servings,
	onServingsChange,
}: HomeFeedSectionProps): ReactElement => {
	const Icon = sectionIcons[section.key] ?? Sparkles;

	return (
		<section aria-labelledby={`home-feed-${section.key}-title`}>
			<div className="mb-5 flex items-start gap-3">
				<div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
					<Icon className="size-5" aria-hidden="true" />
				</div>
				<div>
					<p className="text-xs font-extrabold uppercase tracking-[0.16em] text-primary">{section.key === "recommended" ? "Picked for you" : "Your kitchen"}</p>
					<h2 id={`home-feed-${section.key}-title`} className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">{section.title}</h2>
					<p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">{section.description}</p>
					{section.key === "use_soon" ? (
						<div className="mt-3 flex flex-wrap items-center gap-2">
							<label htmlFor="use-soon-servings" className="text-sm font-bold text-foreground">Plan for</label>
							<select id="use-soon-servings" aria-label="Use soon servings" value={servings} onChange={(event) => onServingsChange(Number(event.target.value))} className="min-h-10 rounded-lg border border-input bg-background px-3 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
								{Array.from({ length: 12 }, (_, index) => index + 1).map((servings) => <option key={servings} value={servings}>{servings} {servings === 1 ? "serving" : "servings"}</option>)}
							</select>
						</div>
					) : null}
				</div>
			</div>
			<div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4 2xl:gap-5">
				{section.recipes.map((recipe: RecipeSummary) => (
					<div key={recipe.recipe_id} className="min-w-0">
						<RecipeCard
							recipe={recipe}
							favorite={wishlist.some((item) => Number(item.recipe?.recipe_id ?? item.recipe_id) === Number(recipe.recipe_id))}
							onToggleFavorite={() => onClickFavorite(recipe.recipe_id)}
							onNotInterested={section.key === "recommended" && onNotInterested ? () => onNotInterested(recipe.recipe_id) : undefined}
							notInterestedPending={section.key === "recommended" ? notInterestedPending : false}
						/>
						{section.key === "use_soon" ? (
							<div aria-live="polite" className="-mt-px rounded-b-xl border-x border-b border-border bg-muted/40 px-4 pb-4 pt-3 sm:px-5">
								<p className="text-sm font-bold text-foreground">{getPantryAmountSummary(recipe)}</p>
								<p className="mt-1 text-xs text-muted-foreground">Scaled to {recipe.pantry_servings ?? 4} servings · {recipe.pantry_expiring_count ?? 0} matching ingredient{recipe.pantry_expiring_count === 1 ? "" : "s"} expiring within 3 days.</p>
								{recipe.pantry_missing_ingredients?.length ? <ul className="mt-2 space-y-1 text-sm text-foreground">{recipe.pantry_missing_ingredients.slice(0, 3).map((ingredient) => <li key={ingredient.name}>{ingredient.name}: {ingredient.quantity === null || !ingredient.unit ? "amount unavailable" : `${ingredient.quantity} ${pantryUnitLabels[ingredient.unit] ?? ingredient.unit} needed`}</li>)}</ul> : null}
							</div>
						) : null}
						{section.key === "recommended" ? (
							<div className="-mt-px rounded-b-xl border-x border-b border-border bg-muted/40 px-4 pb-4 pt-3 sm:px-5">
								<p className="text-xs font-black uppercase tracking-[0.12em] text-primary">Why this fits</p>
								<p className="mt-1 text-sm font-semibold leading-5 text-foreground">{getRecommendationReason(recipe)}</p>
								<p className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
									<Utensils className="size-3.5" aria-hidden="true" />
									{getPantryRelevance(recipe)}
								</p>
							</div>
						) : null}
					</div>
				))}
			</div>
		</section>
	);
};

export type PersonalizedHomeFeedProps = {
	isAuthenticated: boolean;
	userId?: number | string;
	wishlist: WishlistItem[];
	onClickFavorite: (recipeId: number) => void | Promise<void>;
};

const PersonalizedHomeFeed = ({
	isAuthenticated,
	userId,
	wishlist,
	onClickFavorite,
}: PersonalizedHomeFeedProps): ReactElement => {
	const [servings, setServings] = useState(4);
	const { data, isLoading, isError, refetch } = useHomeFeedQuery(isAuthenticated, servings);
	const updateServings = (value: number) => {
		if (Number.isInteger(value) && value >= 1 && value <= 12) setServings(value);
	};
	const dismissRecommendation = useDismissRecommendationMutation();
	const sections = (data?.sections ?? [])
		.filter((section) => section.recipes?.length > 0)
		.slice(0, HOME_FEED_SECTION_LIMIT)
		.map((section) => ({
			...section,
			recipes: section.recipes.slice(0, HOME_FEED_RECIPE_LIMIT),
		}));

	if (isLoading) {
		return (
			<section aria-busy="true" aria-labelledby="home-feed-loading-title" className="rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8">
				<p className="text-xs font-extrabold uppercase tracking-[0.16em] text-primary">{isAuthenticated ? "Personalizing your kitchen" : "Fresh from the kitchen"}</p>
				<h2 id="home-feed-loading-title" className="mt-2 text-2xl font-black tracking-tight">Finding a few good ideas</h2>
				<div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
					{[1, 2, 3, 4].map((item) => <div key={item} className="aspect-[4/3] animate-pulse rounded-2xl bg-muted" />)}
				</div>
			</section>
		);
	}

	if (isError) {
		return (
			<section role="alert" className="rounded-3xl border border-destructive/30 bg-destructive/5 p-6 sm:p-8">
				<p className="text-xs font-extrabold uppercase tracking-[0.16em] text-destructive">Home feed unavailable</p>
				<h2 className="mt-2 text-2xl font-black tracking-tight">We could not load your recipe ideas.</h2>
				<p className="mt-2 text-sm text-muted-foreground">Your saved recipes and the full recipe explorer are still available.</p>
				<button type="button" className="mt-5 inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 text-sm font-bold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void refetch()}>Try again</button>
			</section>
		);
	}

	return (
		<section aria-labelledby="home-feed-title" className="space-y-8">
			{isAuthenticated && data?.kitchen ? <KitchenCommandCenter kitchen={data.kitchen} userId={userId} /> : null}
			<div className="rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8">
				<div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
					<div>
						<p className="text-xs font-extrabold uppercase tracking-[0.16em] text-primary">{isAuthenticated ? "Personalized for you" : "A fresh start"}</p>
						<h2 id="home-feed-title" className="mt-2 max-w-3xl text-3xl font-black tracking-tight sm:text-4xl">{isAuthenticated ? "Recipes that fit your kitchen" : "Find something delicious for today"}</h2>
						<p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{isAuthenticated ? "Your feed blends what you saved, what you rated, what is in your pantry, and what you planned next." : "Start with a quick idea or see what the community is cooking."}</p>
					</div>
					<Link to={isAuthenticated ? "/pantry" : "/food"} className="inline-flex min-h-11 shrink-0 items-center gap-2 text-sm font-bold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
						{isAuthenticated ? "Update your pantry" : "Explore all recipes"} <ArrowRight className="size-4" aria-hidden="true" />
					</Link>
				</div>
			</div>
			{sections.map((section) => <HomeFeedSection key={section.key} section={section} wishlist={wishlist} onClickFavorite={onClickFavorite} onNotInterested={isAuthenticated ? (recipeId) => { if (!dismissRecommendation.isPending) dismissRecommendation.mutate(recipeId); } : undefined} notInterestedPending={dismissRecommendation.isPending} servings={servings} onServingsChange={updateServings} />)}
		</section>
	);
};

export default PersonalizedHomeFeed;
