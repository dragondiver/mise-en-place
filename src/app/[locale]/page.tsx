"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { RecipeCard } from "@/components/RecipeCard";
import { TagFilter } from "@/components/TagFilter";
import { Spinner } from "@/components/Spinner";
import { PageHelp } from "@/components/PageHelp";
import { request } from "@/lib/client-request";

type Recipe = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  prepTime: number | null;
  cookTime: number | null;
  tags: { tag: { name: string } }[];
  favorites: { userId: string }[];
  caloriesPerServing: string | null;
  proteinPerServing: string | null;
};

const SOURCE_OPTIONS = [
  { value: null, labelKey: "allSources" },
  { value: "manual", labelKey: "manual" },
  { value: "ai_generated", labelKey: "ai_generated" },
  { value: "scanned", labelKey: "scanned" },
] as const;

function MobileFab({ t, tRecipe }: { t: ReturnType<typeof useTranslations>; tRecipe: ReturnType<typeof useTranslations> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  return (
    <div ref={ref} className="md:hidden fixed bottom-20 right-4 z-40">
      {open && (
        <div className="mb-2 flex flex-col gap-2 items-end">
          <Link
            href="/recipes/new"
            className="flex items-center gap-2 bg-white border shadow-lg rounded-full pl-4 pr-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
          >
            {t("addRecipe")}
          </Link>
          <Link
            href="/recipes/scan"
            className="flex items-center gap-2 bg-white border shadow-lg rounded-full pl-4 pr-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
          >
            {t("scanRecipe")}
          </Link>
          <Link
            href="/recipes/import"
            className="flex items-center gap-2 bg-white border shadow-lg rounded-full pl-4 pr-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
          >
            {tRecipe("importFromUrl")}
          </Link>
          <Link
            href="/recipes/import?tab=pdf"
            className="flex items-center gap-2 bg-white border shadow-lg rounded-full pl-4 pr-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
          >
            {tRecipe("uploadPdf")}
          </Link>
          <Link
            href="/suggestions"
            className="flex items-center gap-2 bg-white border shadow-lg rounded-full pl-4 pr-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
          >
            {t("aiSuggestion")}
          </Link>
        </div>
      )}
      <button
        onClick={() => setOpen(!open)}
        className={`w-12 h-12 rounded-full flex items-center justify-center shadow-lg transition-all text-xl text-white ${
          open ? "bg-stone-600 rotate-45" : "bg-stone-900 hover:bg-stone-800"
        }`}
        aria-label={t("addRecipe")}
      >
        +
      </button>
    </div>
  );
}

export default function DashboardPage() {
  const t = useTranslations("dashboard");
  const tRecipe = useTranslations("recipe");
  const tCommon = useTranslations("common");
  const [favoriteFailed, setFavoriteFailed] = useState(false);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [search, setSearch] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [loadingRecipes, setLoadingRecipes] = useState(true);
  const [showFilters, setShowFilters] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [tagsFailed, setTagsFailed] = useState(false);

  useEffect(() => {
    fetch("/api/tags")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((tags: { name: string }[]) => setAllTags(tags.map((t) => t.name)))
      .catch(() => setTagsFailed(true));
  }, []);

  // Fetch only — setLoadingRecipes(true) happens during render below, the
  // instant a filter changes, so this effect never calls setState synchronously.
  // Only the latest request may set state: starting a new fetch aborts the
  // previous one, and a superseded request never touches state (#225).
  const abortRef = useRef<AbortController | null>(null);
  const fetchRecipes = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (selectedTag) params.set("tag", selectedTag);
    if (favoritesOnly) params.set("favorites", "true");
    if (sourceFilter) params.set("source", sourceFilter);
    return fetch(`/api/recipes?${params}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(res)))
      .then((data: Recipe[]) => {
        if (controller.signal.aborted) return;
        setRecipes(data);
        setLoadFailed(false);
        setLoadingRecipes(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setLoadFailed(true);
        setLoadingRecipes(false);
      });
  }, [search, selectedTag, favoritesOnly, sourceFilter]);

  const filters = { search, selectedTag, favoritesOnly, sourceFilter };
  const [prevFilters, setPrevFilters] = useState(filters);
  if (
    prevFilters.search !== filters.search ||
    prevFilters.selectedTag !== filters.selectedTag ||
    prevFilters.favoritesOnly !== filters.favoritesOnly ||
    prevFilters.sourceFilter !== filters.sourceFilter
  ) {
    setPrevFilters(filters);
    setLoadingRecipes(true);
  }

  useEffect(() => {
    fetchRecipes();
    return () => abortRef.current?.abort();
  }, [fetchRecipes]);

  const toggleFavorite = useCallback(async (recipeId: string, isFav: boolean) => {
    setFavoriteFailed(false);
    const res = await request(`/api/recipes/${recipeId}/favorite`, isFav ? "DELETE" : "POST");
    if (!res.ok) {
      setFavoriteFailed(true);
      return;
    }
    setLoadingRecipes(true);
    fetchRecipes();
  }, [fetchRecipes]);

  const clearFilters = useCallback(() => {
    setSearch("");
    setSelectedTag(null);
    setFavoritesOnly(false);
    setSourceFilter(null);
  }, []);

  const hasActiveFilters = Boolean(search || selectedTag || favoritesOnly || sourceFilter);

  return (
    <div className="space-y-4">
      {/* Heading */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-stone-900">{t("title")}</h1>
            <PageHelp pageKey="recipes" />
          </div>
          {recipes.length > 0 && !loadFailed && (
            <p className="text-xs text-stone-400 mt-0.5">{recipes.length} {t("recipeCount")}</p>
          )}
        </div>
        {/* Desktop action buttons */}
        <div className="hidden md:flex gap-2">
          <Link
            href="/recipes/new"
            className="bg-stone-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-stone-800 transition-colors"
          >
            + {t("addRecipe")}
          </Link>
          <Link
            href="/recipes/scan"
            className="bg-white border border-stone-200 px-4 py-2 rounded-lg text-sm text-stone-600 hover:bg-stone-50 transition-colors"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 inline-block">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" />
            </svg>{" "}
            {t("scanRecipe")}
          </Link>
          <Link
            href="/recipes/import"
            className="bg-white border border-stone-200 px-4 py-2 rounded-lg text-sm text-stone-600 hover:bg-stone-50 transition-colors"
          >
            <svg viewBox="0 0 20 20" fill="none" className="w-4 h-4 inline-block" stroke="currentColor" strokeWidth="1.5">
              <path d="M10 3v10m0 0-3-3m3 3 3-3M3 17h14" strokeLinecap="round" strokeLinejoin="round" />
            </svg>{" "}
            {tRecipe("importFromUrl")}
          </Link>
          <Link
            href="/recipes/import?tab=pdf"
            className="bg-white border border-stone-200 px-4 py-2 rounded-lg text-sm text-stone-600 hover:bg-stone-50 transition-colors"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 inline-block">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" />
            </svg>{" "}
            {tRecipe("uploadPdf")}
          </Link>
          <Link
            href="/suggestions"
            className="bg-white border border-stone-200 px-4 py-2 rounded-lg text-sm text-stone-600 hover:bg-stone-50 transition-colors"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 inline-block">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>{" "}
            {t("aiSuggestion")}
          </Link>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-2">
        {/* Search */}
        <div className="flex-1 min-w-0 flex items-center gap-2 bg-white border border-stone-200 rounded-lg px-3 py-2">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 text-stone-400 flex-shrink-0">
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("search")}
            className="flex-1 text-sm text-stone-900 placeholder:text-stone-400 outline-none bg-transparent min-w-0"
          />
        </div>

        {/* Favorites toggle */}
        <button
          onClick={() => setFavoritesOnly(!favoritesOnly)}
          aria-pressed={favoritesOnly}
          className={`px-3 py-2 text-sm rounded-lg transition-colors flex-shrink-0 ${
            favoritesOnly
              ? "bg-amber-100 text-amber-800"
              : "bg-white border border-stone-200 text-stone-500 hover:bg-stone-50"
          }`}
        >
          ⭐
        </button>

        {/* Filter toggle */}
        <button
          onClick={() => setShowFilters(!showFilters)}
          aria-expanded={showFilters}
          className={`flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors flex-shrink-0 ${
            showFilters || selectedTag || sourceFilter
              ? "bg-indigo-600 text-white"
              : "bg-white border border-stone-200 text-stone-500 hover:bg-stone-50"
          }`}
        >
          <svg viewBox="0 0 16 16" fill="currentColor" className="w-3.5 h-3.5">
            <path d="M1.5 3.5A.5.5 0 0 1 2 3h12a.5.5 0 0 1 0 1H2a.5.5 0 0 1-.5-.5zM3 7.5A.5.5 0 0 1 3.5 7h9a.5.5 0 0 1 0 1h-9A.5.5 0 0 1 3 7.5zm2 4A.5.5 0 0 1 5.5 11h5a.5.5 0 0 1 0 1h-5a.5.5 0 0 1-.5-.5z"/>
          </svg>
          {selectedTag || sourceFilter
            ? [selectedTag, sourceFilter && tRecipe(SOURCE_OPTIONS.find(o => o.value === sourceFilter)!.labelKey)].filter(Boolean).join(", ")
            : "Filter"}
        </button>
      </div>

      {/* Inline filter panel */}
      {showFilters && (
        <div className="space-y-2">
          {/* Source options */}
          <div className="flex flex-wrap gap-1.5">
            {SOURCE_OPTIONS.map((opt) => (
              <button
                key={String(opt.value)}
                onClick={() => setSourceFilter(opt.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors ${
                  sourceFilter === opt.value
                    ? "bg-indigo-600 text-white"
                    : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                }`}
              >
                {tRecipe(opt.labelKey)}
              </button>
            ))}
          </div>
          {/* Tag pills */}
          {tagsFailed && (
            <p role="alert" className="text-xs text-red-700">{t("tagsLoadError")}</p>
          )}
          {allTags.length > 0 && (
            <TagFilter tags={allTags} selected={selectedTag} onSelect={setSelectedTag} />
          )}
        </div>
      )}

      {favoriteFailed && (
        <p role="alert" className="text-sm text-red-700">{tCommon("saveFailed")}</p>
      )}

      {/* Recipe list */}
      {loadingRecipes ? (
        <Spinner label={t("search")} />
      ) : loadFailed ? (
        <div role="alert" className="py-14 text-center space-y-2">
          <p className="text-sm text-red-700">{t("loadError")}</p>
          <button
            onClick={() => {
              setLoadingRecipes(true);
              fetchRecipes();
            }}
            className="text-sm text-amber-700 hover:text-amber-800 font-medium transition-colors"
          >
            {t("retry")}
          </button>
        </div>
      ) : recipes.length === 0 ? (
        hasActiveFilters ? (
          <div className="py-14 text-center space-y-2">
            <p className="text-sm font-medium text-stone-600">{t("noResultsTitle")}</p>
            <p className="text-sm text-stone-400">{t("noResultsHint")}</p>
            <button
              onClick={clearFilters}
              className="mt-1 text-sm text-amber-700 hover:text-amber-800 font-medium transition-colors"
            >
              {t("clearFilters")}
            </button>
          </div>
        ) : (
          <div className="py-14 text-center space-y-2">
            <p className="text-sm font-medium text-stone-600">{t("noRecipes")}</p>
            <p className="text-sm text-stone-400">{t("noRecipesHint")}</p>
            <div className="flex justify-center gap-3 pt-1">
              <Link
                href="/recipes/new"
                className="text-sm font-medium bg-stone-900 text-white px-4 py-2 rounded-lg hover:bg-stone-800 transition-colors"
              >
                {t("addRecipe")}
              </Link>
              <Link
                href="/suggestions"
                className="text-sm text-stone-500 hover:text-stone-700 px-4 py-2 transition-colors"
              >
                {t("aiSuggestion")} →
              </Link>
            </div>
          </div>
        )
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {recipes.map((recipe) => (
            <RecipeCard
              key={recipe.id}
              recipe={recipe}
              onToggleFavorite={toggleFavorite}
            />
          ))}
        </div>
      )}

      {/* Mobile FAB with menu */}
      <MobileFab t={t} tRecipe={tRecipe} />
    </div>
  );
}
