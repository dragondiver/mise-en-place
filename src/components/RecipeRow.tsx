"use client";

import Link from "next/link";
import Image from "next/image";
import { useTranslations } from "next-intl";

type RecipeTag = { tag: { name: string } };
type RecipeFavorite = { userId: string };

type Recipe = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  prepTime: number | null;
  cookTime: number | null;
  tags: RecipeTag[];
  favorites: RecipeFavorite[];
  caloriesPerServing: string | null;
  proteinPerServing: string | null;
};

export function RecipeRow({
  recipe,
  onToggleFavorite,
}: {
  recipe: Recipe;
  onToggleFavorite: (id: string, isFav: boolean) => void;
}) {
  const t = useTranslations("recipe");
  const isFavorite = recipe.favorites.length > 0;
  const totalTime = (recipe.prepTime || 0) + (recipe.cookTime || 0);
  const firstTag = recipe.tags[0]?.tag.name;

  return (
    <Link
      href={`/recipes/${recipe.id}`}
      className="bg-white border border-stone-200 rounded-xl px-3 py-2.5 flex items-center gap-3 hover:border-stone-300 hover:shadow-sm transition-all duration-150"
    >
      {/* Thumbnail */}
      {recipe.imageUrl ? (
        <div className="relative w-11 h-11 flex-shrink-0">
          <Image
            src={recipe.imageUrl}
            alt={recipe.title}
            fill
            unoptimized
            className="object-cover rounded-lg"
          />
        </div>
      ) : (
        <div className="w-11 h-11 flex-shrink-0 rounded-lg bg-gradient-to-br from-amber-100 to-stone-200" />
      )}

      {/* Info */}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-stone-900 truncate">{recipe.title}</p>
        <div className="flex items-center gap-1.5 mt-0.5">
          {totalTime > 0 && (
            <span className="text-xs text-stone-400 flex items-center gap-0.5">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3 h-3">
                <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
              </svg>
              {totalTime} {t("minutes")}
            </span>
          )}
          {firstTag && (
            <span className="text-[10px] font-semibold bg-amber-100 text-amber-800 rounded-full px-2 py-0.5">
              {firstTag}
            </span>
          )}
          {recipe.caloriesPerServing && (
            <span className="text-[10px] bg-stone-100 text-stone-500 rounded-full px-2 py-0.5 ml-auto flex-shrink-0">
              ~{Math.round(Number(recipe.caloriesPerServing))} kcal
              {recipe.proteinPerServing && ` · ${Math.round(Number(recipe.proteinPerServing))} g`}
            </span>
          )}
        </div>
      </div>

      {/* Star */}
      <button
        onClick={(e) => {
          e.preventDefault();
          onToggleFavorite(recipe.id, isFavorite);
        }}
        className={`text-lg flex-shrink-0 transition-colors ${
          isFavorite ? "text-amber-500" : "text-stone-300 hover:text-amber-400"
        }`}
        aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
      >
        <svg viewBox="0 0 24 24" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4"
          fill={isFavorite ? "currentColor" : "none"} stroke="currentColor">
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      </button>
    </Link>
  );
}
