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
  caloriesPerServing?: string | null;
  proteinPerServing?: string | null;
  rating?: number | null;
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

const MiniStars = ({ rating }: { rating: number }) => (
  <div className="flex gap-0.5 mt-1">
    {[1, 2, 3, 4, 5].map((s) => (
      <svg key={s} viewBox="0 0 24 24" strokeWidth="1.5" className="w-3 h-3"
        fill={rating >= s ? "currentColor" : "none"}
        stroke="currentColor"
        style={{ color: rating >= s ? "#f59e0b" : "#d6d3d1" }}>
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
      </svg>
    ))}
  </div>
);

const PlateIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-8 h-8 text-stone-300">
    <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h1v5a1 1 0 0 0 2 0V2z" />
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
      className="group bg-white rounded-xl border border-stone-200 overflow-hidden hover:shadow-md hover:border-stone-300 transition-[box-shadow,border-color] duration-200"
    >
      {recipe.imageUrl ? (
        <div className="relative w-full aspect-[4/3] overflow-hidden">
          <Image
            src={recipe.imageUrl}
            alt={recipe.title}
            fill
            unoptimized
            className="object-cover group-hover:scale-105 transition-transform duration-300"
          />
        </div>
      ) : (
        <div className="w-full aspect-[4/3] bg-gradient-to-br from-amber-50 to-stone-100 flex items-center justify-center">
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
            className={`flex-shrink-0 -mr-1.5 -mt-1 w-9 h-9 flex items-center justify-center rounded-lg transition-colors ${isFavorite ? "text-amber-500" : "text-stone-300 hover:text-amber-400"}`}
            aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
          >
            <StarIcon filled={isFavorite} />
          </button>
        </div>
        {recipe.rating != null && <MiniStars rating={recipe.rating} />}
        {recipe.description && (
          <p className="text-stone-500 text-sm mt-1 line-clamp-2 leading-relaxed">
            {recipe.description}
          </p>
        )}
        <div className="flex items-center justify-between mt-3">
          {totalTime > 0 ? (
            <span className="text-stone-400 text-xs flex items-center gap-1">
              <ClockIcon /> {totalTime} {t("minutes")}
            </span>
          ) : <span />}
          <div className="flex gap-1 justify-end">
            {recipe.tags[0] && (
              <span className="px-2 py-0.5 bg-amber-100 text-amber-800 text-[10px] font-medium rounded-full">
                {recipe.tags[0].tag.name}
              </span>
            )}
            {recipe.tags.length > 1 && (
              <span className="px-2 py-0.5 bg-stone-100 text-stone-400 text-[10px] font-medium rounded-full">
                +{recipe.tags.length - 1}
              </span>
            )}
          </div>
        </div>
        {recipe.caloriesPerServing && (
          <p className="text-[10px] text-stone-400 tabular-nums mt-2">
            ~{Math.round(Number(recipe.caloriesPerServing))} kcal
            {recipe.proteinPerServing && ` · ${Math.round(Number(recipe.proteinPerServing))} g`}
          </p>
        )}
      </div>
    </Link>
  );
}
