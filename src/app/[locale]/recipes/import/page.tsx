"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { useRouter, useSearchParams, useParams } from "next/navigation";
import Link from "next/link";
import type { ScrapedRecipe } from "@/lib/recipe-scraper";

export default function ImportPage() {
  const t = useTranslations("recipe");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale } = useParams<{ locale: string }>();

  const [url, setUrl] = useState(searchParams.get("url") ?? "");
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const [recipes, setRecipes] = useState<ScrapedRecipe[]>([]);
  const [importingIndex, setImportingIndex] = useState<number | null>(null);

  async function doPreview(targetUrl: string) {
    if (!targetUrl) return;
    setStatus("loading");
    setError("");
    setRecipes([]);

    const res = await fetch("/api/recipes/import/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: targetUrl }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { error?: string };
      setError(data.error ?? t("importFetchError"));
      setStatus("error");
      return;
    }

    const data = await res.json() as { recipes: ScrapedRecipe[] };
    setRecipes(data.recipes);
    setStatus("done");
  }

  // Auto-trigger when arriving from share sheet
  useEffect(() => {
    const sharedUrl = searchParams.get("url");
    if (sharedUrl) doPreview(sharedUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleImport(recipe: ScrapedRecipe, index: number) {
    setImportingIndex(index);

    const body = {
      title: recipe.title,
      description: recipe.description,
      servings: recipe.servings ?? 4,
      prepTime: recipe.prepTime,
      cookTime: recipe.cookTime,
      instructions: recipe.instructions.length > 0 ? recipe.instructions : [""],
      ingredients:
        recipe.ingredients.length > 0
          ? recipe.ingredients.map((i) => ({
              name: i.name,
              amount: i.amount ?? null,
              unit: i.unit ?? null,
              category: null,
            }))
          : [{ name: "Zutat", amount: null, unit: null, category: null }],
      imageUrl: recipe.imageUrl,
      source: "imported" as const,
      language: "de",
    };

    const res = await fetch("/api/recipes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    setImportingIndex(null);

    if (res.ok) {
      const created = await res.json() as { id: string };
      router.push(`/${locale}/recipes/${created.id}`);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href={`/${locale}`} className="text-stone-400 hover:text-stone-700 text-sm">
          ← Zurück
        </Link>
        <h1 className="text-2xl font-bold">{t("importFromUrl")}</h1>
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); doPreview(url); }}
        className="flex gap-2"
      >
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={t("importUrlPlaceholder")}
          required
          className="flex-1 border border-stone-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent"
        />
        <button
          type="submit"
          disabled={status === "loading"}
          className="bg-amber-600 text-white px-5 py-3 rounded-xl text-sm font-medium hover:bg-amber-700 disabled:opacity-50 transition-colors"
        >
          {status === "loading" ? t("importLoading") : t("importPreview")}
        </button>
      </form>

      {status === "error" && <p className="text-red-500 text-sm">{error}</p>}

      {status === "done" && recipes.length === 0 && (
        <p className="text-stone-400 text-sm">{t("importNoRecipes")}</p>
      )}

      {recipes.length > 0 && (
        <div className="space-y-3">
          <p className="text-sm text-stone-500">{t("importFoundRecipes", { count: recipes.length })}</p>
          {recipes.map((recipe, i) => (
            <div
              key={i}
              className="bg-white rounded-xl border border-stone-200 p-5 flex items-start justify-between gap-4"
            >
              <div className="flex-1 min-w-0">
                <h2 className="font-semibold text-stone-900 truncate">{recipe.title}</h2>
                {recipe.description && (
                  <p className="text-sm text-stone-500 mt-1 line-clamp-2">{recipe.description}</p>
                )}
                <p className="text-xs text-stone-400 mt-2">
                  {recipe.ingredients.length} Zutaten · {recipe.instructions.length} Schritte
                  {recipe.prepTime ? ` · ${recipe.prepTime} min Vorbereitung` : ""}
                  {recipe.cookTime ? ` · ${recipe.cookTime} min Kochen` : ""}
                </p>
              </div>
              <button
                onClick={() => handleImport(recipe, i)}
                disabled={importingIndex === i}
                className="bg-amber-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-amber-700 disabled:opacity-50 transition-colors flex-shrink-0"
              >
                {importingIndex === i ? t("importImporting") : t("importRecipeButton")}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
