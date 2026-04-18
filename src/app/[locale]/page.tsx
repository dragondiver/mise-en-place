"use client";

import { useEffect, useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { RecipeCard } from "@/components/RecipeCard";
import { SearchBar } from "@/components/SearchBar";
import { TagFilter } from "@/components/TagFilter";

type Recipe = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  prepTime: number | null;
  cookTime: number | null;
  tags: { tag: { name: string } }[];
  favorites: { userId: string }[];
};

export default function DashboardPage() {
  const t = useTranslations("dashboard");
  const tRecipe = useTranslations("recipe");
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [search, setSearch] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);
  const [allTags, setAllTags] = useState<string[]>([]);

  // Fetch all tags independently so the tag list stays stable when filtering
  useEffect(() => {
    fetch("/api/tags")
      .then((r) => (r.ok ? r.json() : []))
      .then((tags: { name: string }[]) => setAllTags(tags.map((t) => t.name)))
      .catch(() => {});
  }, []);

  const fetchRecipes = useCallback(async () => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (selectedTag) params.set("tag", selectedTag);
    if (favoritesOnly) params.set("favorites", "true");
    if (sourceFilter) params.set("source", sourceFilter);
    const res = await fetch(`/api/recipes?${params}`);
    if (!res.ok) return;
    const data: Recipe[] = await res.json();
    setRecipes(data);
  }, [search, selectedTag, favoritesOnly, sourceFilter]);

  useEffect(() => {
    fetchRecipes();
  }, [fetchRecipes]);

  const toggleFavorite = useCallback(async (recipeId: string, isFav: boolean) => {
    await fetch(`/api/recipes/${recipeId}/favorite`, {
      method: isFav ? "DELETE" : "POST",
    });
    fetchRecipes();
  }, [fetchRecipes]);

  const sourceOptions: { value: string | null; label: string }[] = [
    { value: null, label: tRecipe("allSources") },
    { value: "manual", label: tRecipe("manual") },
    { value: "ai_generated", label: tRecipe("ai_generated") },
    { value: "scanned", label: tRecipe("scanned") },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <div className="flex gap-2">
          <Link
            href="/recipes/new"
            className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-indigo-700"
          >
            + {t("addRecipe")}
          </Link>
          <Link
            href="/recipes/scan"
            className="bg-white border px-4 py-2 rounded-lg text-sm hover:bg-gray-50"
          >
            📷 {t("scanRecipe")}
          </Link>
          <Link
            href="/suggestions"
            className="bg-white border px-4 py-2 rounded-lg text-sm hover:bg-gray-50"
          >
            ✨ {t("aiSuggestion")}
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <SearchBar value={search} onChange={setSearch} />
        <button
          onClick={() => setFavoritesOnly(!favoritesOnly)}
          className={`px-3 py-1 text-sm rounded-full transition-colors ${
            favoritesOnly
              ? "bg-yellow-100 text-yellow-800"
              : "bg-gray-100 text-gray-700 hover:bg-gray-200"
          }`}
        >
          ⭐ {t("favorites")}
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {sourceOptions.map((opt) => (
          <button
            key={opt.value ?? "all"}
            onClick={() => setSourceFilter(opt.value)}
            className={`px-3 py-1 text-sm rounded-full transition-colors ${
              sourceFilter === opt.value
                ? "bg-indigo-600 text-white"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {allTags.length > 0 && (
        <TagFilter
          tags={allTags}
          selected={selectedTag}
          onSelect={setSelectedTag}
        />
      )}

      {recipes.length === 0 ? (
        <p className="text-gray-500 text-center py-12">{t("noRecipes")}</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {recipes.map((recipe) => (
            <RecipeCard
              key={recipe.id}
              recipe={recipe}
              onToggleFavorite={toggleFavorite}
            />
          ))}
        </div>
      )}
    </div>
  );
}
