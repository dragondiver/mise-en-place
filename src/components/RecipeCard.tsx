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
};

export function RecipeCard({
  recipe,
  onToggleFavorite,
}: {
  recipe: Recipe;
  onToggleFavorite: (id: string, isFav: boolean) => void;
}) {
  const t = useTranslations("recipe");
  const isFavorite = recipe.favorites.length > 0;
  const totalTime = (recipe.prepTime || 0) + (recipe.cookTime || 0);

  return (
    <Link
      href={`/recipes/${recipe.id}`}
      className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden hover:shadow-md transition-shadow"
    >
      {recipe.imageUrl ? (
        <div className="relative w-full h-40">
          <Image src={recipe.imageUrl} alt={recipe.title} fill className="object-cover" />
        </div>
      ) : (
        <div className="w-full h-40 bg-gradient-to-br from-indigo-100 to-purple-100 flex items-center justify-center text-4xl">
          🍽️
        </div>
      )}
      <div className="p-4">
        <div className="flex justify-between items-start">
          <h3 className="font-semibold text-lg leading-tight">{recipe.title}</h3>
          <button
            onClick={(e) => {
              e.preventDefault();
              onToggleFavorite(recipe.id, isFavorite);
            }}
            className="text-xl ml-2 flex-shrink-0"
            aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
          >
            {isFavorite ? "⭐" : "☆"}
          </button>
        </div>
        {recipe.description && (
          <p className="text-gray-500 text-sm mt-1 line-clamp-2">
            {recipe.description}
          </p>
        )}
        {totalTime > 0 && (
          <p className="text-gray-400 text-xs mt-2">
            {totalTime} {t("minutes")}
          </p>
        )}
        <div className="flex flex-wrap gap-1 mt-2">
          {recipe.tags.map(({ tag }) => (
            <span
              key={tag.name}
              className="px-2 py-0.5 bg-indigo-50 text-indigo-700 text-xs rounded-full"
            >
              {tag.name}
            </span>
          ))}
        </div>
      </div>
    </Link>
  );
}
