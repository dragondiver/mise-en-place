"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { RecipeCard } from "@/components/RecipeCard";
import { PageHelp } from "@/components/PageHelp";
import type { GeneratedRecipe } from "@/lib/ai";
import { translateApiError } from "@/lib/api-errors";
import { isSprigUnit } from "@/lib/units";
import { useUnitLabel } from "@/lib/use-unit-label";

type SuggestedRecipe = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  prepTime: number | null;
  cookTime: number | null;
  tags: { tag: { name: string } }[];
  favorites: { userId: string }[];
};

function SkeletonCard() {
  return (
    <div className="bg-white rounded-xl border overflow-hidden animate-pulse">
      <div className="aspect-[4/3] bg-stone-100" />
      <div className="p-3 space-y-2">
        <div className="h-4 bg-stone-100 rounded w-3/4" />
        <div className="h-3 bg-stone-100 rounded w-1/2" />
      </div>
    </div>
  );
}

function GeneratingSkeleton() {
  return (
    <div className="border-t border-stone-100 pt-5 space-y-5 animate-pulse">
      <div className="space-y-2">
        <div className="h-5 bg-stone-100 rounded w-2/3" />
        <div className="h-3 bg-stone-100 rounded w-full" />
        <div className="h-3 bg-stone-100 rounded w-4/5" />
      </div>
      <div className="space-y-2">
        <div className="h-3 bg-stone-100 rounded w-1/4 mb-3" />
        {[80, 60, 70, 55, 65].map((w, i) => (
          <div key={i} className="flex gap-2">
            <div className="h-3 bg-stone-100 rounded w-10 flex-shrink-0" />
            <div className="h-3 bg-stone-100 rounded w-10 flex-shrink-0" />
            <div className={`h-3 bg-stone-100 rounded`} style={{ width: `${w}%` }} />
          </div>
        ))}
      </div>
      <div className="space-y-3">
        <div className="h-3 bg-stone-100 rounded w-1/4" />
        {[90, 75, 85].map((w, i) => (
          <div key={i} className="flex gap-3">
            <div className="w-6 h-6 bg-stone-100 rounded-full flex-shrink-0" />
            <div className="flex-1 space-y-1.5 pt-0.5">
              <div className={`h-3 bg-stone-100 rounded`} style={{ width: `${w}%` }} />
              <div className="h-3 bg-stone-100 rounded w-1/2" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function SuggestionsPage() {
  const t = useTranslations("suggestions");
  const tRecipe = useTranslations("recipe");
  const tCommon = useTranslations("common");
  const tErr = useTranslations("apiErrors");
  const unitLabel = useUnitLabel();
  const router = useRouter();
  const [suggestions, setSuggestions] = useState<SuggestedRecipe[]>([]);
  const [generated, setGenerated] = useState<GeneratedRecipe | null>(null);
  const [cuisine, setCuisine] = useState("");
  const [preferences, setPreferences] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(true);
  const [showGenerateForm, setShowGenerateForm] = useState(false);
  const loadingRef = useRef(false);

  useEffect(() => {
    fetch("/api/ai/suggest")
      .then((r) => (r.ok ? r.json() : []))
      .then(setSuggestions)
      .catch(() => {})
      .finally(() => setLoadingSuggestions(false));
  }, []);

  const generateRecipe = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    setGenerated(null);

    try {
      const res = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cuisine, preferences }),
      });

      if (res.ok) {
        const data = await res.json();
        setGenerated(data);
      } else if (res.status === 429) {
        setError(t("rateLimitError"));
      } else {
        const data = await res.json().catch(() => ({})) as { error?: unknown };
        setError(translateApiError(tErr, data.error, t("generateError")));
      }
    } catch {
      setError(t("generateError"));
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [cuisine, preferences, t, tErr]);

  const saveGenerated = useCallback(async () => {
    if (!generated) return;
    setSaveError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...generated, source: "ai_generated" }),
      });
      if (res.ok) {
        const recipe = await res.json();
        router.push(`/recipes/${recipe.id}`);
      } else {
        const data = await res.json().catch(() => ({})) as { error?: unknown };
        setSaveError(translateApiError(tErr, data.error, tCommon("saveFailed")));
      }
    } catch {
      setSaveError(tCommon("saveFailed"));
    } finally {
      setSaving(false);
    }
  }, [generated, router, tCommon, tErr]);

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-semibold text-stone-900">{t("title")}</h1>
        <PageHelp pageKey="suggestions" />
      </div>

      {/* Generate section */}
      {showGenerateForm ? (
        <div className="bg-white rounded-xl border p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold">{t("generateNew")}</h2>
            {!loading && !generated && (
              <button
                onClick={() => setShowGenerateForm(false)}
                aria-label={tCommon("cancel")}
                className="text-stone-300 hover:text-stone-500 transition-colors"
              >
                <svg viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
                  <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
                </svg>
              </button>
            )}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); generateRecipe(); }} className="space-y-3 mb-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                value={cuisine}
                onChange={(e) => setCuisine(e.target.value)}
                placeholder={t("cuisine")}
                aria-label={t("cuisine")}
                className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-transparent"
              />
              <input
                value={preferences}
                onChange={(e) => setPreferences(e.target.value)}
                placeholder={t("preferences")}
                aria-label={t("preferences")}
                className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-transparent"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="w-full bg-stone-900 text-white px-6 py-2 rounded-lg hover:bg-stone-800 disabled:opacity-50 font-medium"
            >
              {t("generate")}
            </button>
          </form>

          {error && <p className="text-red-500 text-sm mb-4">{error}</p>}

          {loading && <GeneratingSkeleton />}

          {!loading && generated && (
            <div className="border-t border-stone-100 pt-5 space-y-5">
              <div>
                <h3 className="text-lg font-semibold text-stone-900">{generated.title}</h3>
                {generated.description && (
                  <p className="text-sm text-stone-500 mt-1 leading-relaxed">{generated.description}</p>
                )}
              </div>

              <div>
                <h4 className="text-sm font-semibold text-stone-700 mb-2">{tRecipe("ingredients")}</h4>
                <ul className="space-y-1.5">
                  {generated.ingredients.map((ing, i) => (
                    <li key={i} className="flex items-baseline gap-2 text-sm">
                      <span className="font-medium text-stone-900 tabular-nums w-10 text-right flex-shrink-0">
                        {ing.amount}
                      </span>
                      <span className="text-stone-400 w-10 flex-shrink-0">{isSprigUnit(ing.unit) ? unitLabel(ing.unit, ing.amount) : ing.unit}</span>
                      <span className="text-stone-700">{ing.name}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h4 className="text-sm font-semibold text-stone-700 mb-3">{tRecipe("instructions")}</h4>
                <ol className="space-y-3">
                  {generated.instructions.map((step, i) => (
                    <li key={i} className="flex gap-3">
                      <span className="flex-shrink-0 w-6 h-6 bg-amber-100 text-amber-800 rounded-full flex items-center justify-center text-xs font-semibold">
                        {i + 1}
                      </span>
                      <p className="text-sm text-stone-700 pt-0.5 leading-relaxed">{step}</p>
                    </li>
                  ))}
                </ol>
              </div>

              {saveError && <p className="text-red-500 text-sm">{saveError}</p>}
              <div className="flex gap-3 pt-1">
                <button
                  onClick={saveGenerated}
                  disabled={saving}
                  className="flex items-center gap-2 bg-stone-900 text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-stone-800 disabled:opacity-50 transition-colors"
                >
                  {saving && (
                    <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
                      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-20" />
                      <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                    </svg>
                  )}
                  {t("save")}
                </button>
                <button
                  onClick={() => setGenerated(null)}
                  className="px-4 py-2.5 border border-stone-200 text-stone-500 rounded-lg text-sm hover:bg-stone-50 transition-colors"
                >
                  {t("discard")}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <button
          onClick={() => setShowGenerateForm(true)}
          className="w-full border border-dashed border-stone-200 rounded-xl py-4 text-sm text-stone-400 hover:border-stone-300 hover:text-stone-600 hover:bg-stone-50/50 transition-colors flex items-center justify-center gap-2"
        >
          <svg className="w-4 h-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M10 4v12M4 10h12" />
          </svg>
          {t("generateNew")}
        </button>
      )}

      {/* Suggestions grid */}
      {loadingSuggestions ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : suggestions.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {suggestions.map((r) => (
            <RecipeCard
              key={r.id}
              recipe={r}
              onToggleFavorite={() => {}}
            />
          ))}
        </div>
      ) : (
        !showGenerateForm && (
          <p className="text-sm text-stone-400 text-center py-8">{t("noSuggestionsHint")}</p>
        )
      )}
    </div>
  );
}
