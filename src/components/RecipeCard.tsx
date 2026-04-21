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

const ClockIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3 h-3">
    <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
  </svg>
);

const StarIcon = ({ filled }: { filled: boolean }) => (
  <svg viewBox="0 0 24 24" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4"
    fill={filled ? "currentColor" : "none"} stroke="currentColor">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
);

const PlateIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-10 h-10 text-stone-300">
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12h8M12 8v8" />
  </svg>
);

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
      className="group bg-white rounded-xl border border-stone-200 overflow-hidden hover:shadow-md hover:border-stone-300 transition-all duration-200"
    >
      {recipe.imageUrl ? (
        <div className="relative w-full h-44 overflow-hidden">
          <Image
            src={recipe.imageUrl}
            alt={recipe.title}
            fill
            className="object-cover group-hover:scale-105 transition-transform duration-300"
          />
        </div>
      ) : (
        <div className="w-full h-44 bg-gradient-to-br from-amber-50 to-stone-100 flex items-center justify-center">
          <PlateIcon />
        </div>
      )}
      <div className="p-4">
        <div className="flex justify-between items-start gap-2">
          <h3 className="font-semibold text-stone-900 leading-snug line-clamp-2">{recipe.title}</h3>
          <button
            onClick={(e) => {
              e.preventDefault();
              onToggleFavorite(recipe.id, isFavorite);
            }}
            className={`flex-shrink-0 transition-colors ${isFavorite ? "text-amber-500" : "text-stone-300 hover:text-amber-400"}`}
            aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
          >
            <StarIcon filled={isFavorite} />
          </button>
        </div>
        {recipe.description && (
          <p className="text-stone-400 text-sm mt-1 line-clamp-2 leading-relaxed">
            {recipe.description}
          </p>
        )}
        <div className="flex items-center justify-between mt-3">
          {totalTime > 0 ? (
            <span className="text-stone-400 text-xs flex items-center gap-1">
              <ClockIcon /> {totalTime} {t("minutes")}
            </span>
          ) : <span />}
          <div className="flex flex-wrap gap-1 justify-end">
            {recipe.tags.slice(0, 2).map(({ tag }) => (
              <span
                key={tag.name}
                className="px-2 py-0.5 bg-amber-100 text-amber-800 text-xs rounded-full font-medium"
              >
                {tag.name}
              </span>
            ))}
            {recipe.tags.length > 2 && (
              <span className="px-2 py-0.5 bg-stone-100 text-stone-400 text-xs rounded-full">
                +{recipe.tags.length - 2}
              </span>
            )}
          </div>
        </div>
      </div>
    </Link>
  );
}
