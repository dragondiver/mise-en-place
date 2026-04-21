"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "next/link";
import Image from "next/image";
import { ServingsAdjuster } from "@/components/ServingsAdjuster";

type RecipeDetail = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  servings: number;
  prepTime: number | null;
  cookTime: number | null;
  instructions: string[];
  tags: { tag: { name: string } }[];
  ingredients: {
    id: string;
    amount: string;
    unit: string;
    ingredient: { name: string };
  }[];
  favorites: { userId: string }[];
};

export default function RecipeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const t = useTranslations("recipe");
  const tCommon = useTranslations("common");
  const tUnits = useTranslations("units");
  const [recipe, setRecipe] = useState<RecipeDetail | null>(null);
  const [multiplier, setMultiplier] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/recipes/${id}`)
      .then((r) => {
        if (!r.ok) { setError("not_found"); return; }
        return r.json();
      })
      .then((data) => { if (data) setRecipe(data); })
      .catch(() => setError("load_failed"));
  }, [id]);

  if (error) return <p className="text-red-500">{tCommon("error")}</p>;
  if (!recipe) {
    return <p className="text-gray-500">{tCommon("loading")}</p>;
  }

  const isFav = recipe.favorites.length > 0;

  async function toggleFav() {
    await fetch(`/api/recipes/${id}/favorite`, {
      method: isFav ? "DELETE" : "POST",
    });
    const updated = await fetch(`/api/recipes/${id}`).then((r) => r.json());
    setRecipe(updated);
  }

  async function handleDelete() {
    if (!confirm(t("deleteConfirm"))) return;
    await fetch(`/api/recipes/${id}`, { method: "DELETE" });
    router.push("/");
  }

  return (
    <div className="max-w-3xl space-y-6">
      {recipe.imageUrl ? (
        <div className="relative w-full h-64 rounded-xl overflow-hidden">
          <Image
            src={recipe.imageUrl}
            alt={recipe.title}
            fill
            className="object-cover"
          />
        </div>
      ) : (
        <div className="w-full h-48 rounded-xl bg-gradient-to-br from-amber-50 to-stone-100 flex items-center justify-center">
          <svg viewBox="0 0 64 64" fill="none" className="w-16 h-16 text-stone-300">
            <circle cx="32" cy="34" r="18" stroke="currentColor" strokeWidth="2" />
            <circle cx="32" cy="34" r="12" stroke="currentColor" strokeWidth="1.5" opacity="0.5" />
            <path d="M16 14v20M16 14c2 0 4 2 4 5s-2 5-4 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            <path d="M48 14v6m0 0v14m0-14h-3m3 0h3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>
      )}

      <div className="flex items-start justify-between gap-4">
        <h1 className="text-3xl font-bold">{recipe.title}</h1>
        <button
          onClick={toggleFav}
          className="text-2xl flex-shrink-0"
          aria-label={isFav ? "Remove from favorites" : "Add to favorites"}
        >
          {isFav ? "⭐" : "☆"}
        </button>
      </div>

      {recipe.description && (
        <p className="text-gray-600">{recipe.description}</p>
      )}

      <div className="flex flex-wrap gap-4 text-sm text-gray-500">
        {recipe.prepTime && (
          <span>
            {t("prepTime")}: {recipe.prepTime} {t("minutes")}
          </span>
        )}
        {recipe.cookTime && (
          <span>
            {t("cookTime")}: {recipe.cookTime} {t("minutes")}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-1">
        {recipe.tags.map(({ tag }) => (
          <span
            key={tag.name}
            className="px-2 py-0.5 bg-indigo-50 text-indigo-700 text-xs rounded-full"
          >
            {tag.name}
          </span>
        ))}
      </div>

      <ServingsAdjuster
        baseServings={recipe.servings}
        onChange={setMultiplier}
      />

      <div>
        <h2 className="text-xl font-semibold mb-3">{t("ingredients")}</h2>
        <ul className="space-y-1">
          {recipe.ingredients.map((ri) => {
            const scaled = Number(ri.amount) * multiplier;
            const display =
              scaled % 1 === 0 ? scaled.toFixed(0) : scaled.toFixed(1);
            return (
              <li key={ri.id} className="flex gap-2">
                <span className="font-medium w-12 text-right">{display}</span>
                <span className="text-gray-500 w-12">{tUnits(ri.unit as Parameters<typeof tUnits>[0])}</span>
                <span>{ri.ingredient.name}</span>
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        <h2 className="text-xl font-semibold mb-3">{t("instructions")}</h2>
        <ol className="space-y-3">
          {recipe.instructions.map((step, i) => (
            <li key={i} className="flex gap-3">
              <span className="flex-shrink-0 w-7 h-7 bg-indigo-100 text-indigo-700 rounded-full flex items-center justify-center text-sm font-medium">
                {i + 1}
              </span>
              <p className="pt-0.5">{step}</p>
            </li>
          ))}
        </ol>
      </div>

      <div className="flex flex-wrap gap-3 pt-4 border-t">
        <Link
          href={`/recipes/${id}/edit`}
          className="px-4 py-2 bg-white border rounded-lg text-sm hover:bg-gray-50"
        >
          {t("edit")}
        </Link>
        <Link
          href={`/calendar?addRecipe=${id}`}
          className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm hover:bg-indigo-700"
        >
          {t("addToCalendar")}
        </Link>
        <button
          onClick={handleDelete}
          className="px-4 py-2 text-red-600 border border-red-200 rounded-lg text-sm hover:bg-red-50"
        >
          {t("delete")}
        </button>
      </div>
    </div>
  );
}
