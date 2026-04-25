"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { RecipeCard } from "@/components/RecipeCard";
import { Spinner } from "@/components/Spinner";
import { PageHelp } from "@/components/PageHelp";
import type { GeneratedRecipe } from "@/lib/ai";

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

export default function SuggestionsPage() {
  const t = useTranslations("suggestions");
  const tRecipe = useTranslations("recipe");
  const tCommon = useTranslations("common");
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
        setError(t("generateError"));
      }
    } catch {
      setError(t("generateError"));
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [cuisine, preferences, t]);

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
        const errBody = await res.json().catch(() => null);
        console.error("Save failed", res.status, errBody);
        setSaveError(`Fehler ${res.status}: ${JSON.stringify(errBody)}`);
      }
    } catch (err) {
      console.error("Save error", err);
      setSaveError(String(err));
    } finally {
      setSaving(false);
    }
  }, [generated, router, tCommon]);

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <PageHelp pageKey="suggestions" />
      </div>

      <div className="bg-white rounded-xl border p-6">
        <h2 className="text-lg font-semibold mb-4">{t("generateNew")}</h2>
        <form onSubmit={(e) => { e.preventDefault(); generateRecipe(); }} className="space-y-3 mb-4">
          <div className="flex gap-3">
            <input
              value={cuisine}
              onChange={(e) => setCuisine(e.target.value)}
              placeholder={t("cuisine")}
              aria-label={t("cuisine")}
              className="flex-1 min-w-0 border rounded-lg px-4 py-2"
            />
            <input
              value={preferences}
              onChange={(e) => setPreferences(e.target.value)}
              placeholder={t("preferences")}
              aria-label={t("preferences")}
              className="flex-1 min-w-0 border rounded-lg px-4 py-2"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            aria-busy={loading}
            className="w-full bg-stone-900 text-white px-6 py-2 rounded-lg hover:bg-stone-800 disabled:opacity-50 font-medium"
          >
            {loading ? tCommon("loading") : t("generate")}
          </button>
        </form>

        {loading && <Spinner className="w-10 h-10" label={tCommon("loading")} />}

        {error && <p className="text-red-500 text-sm mb-4">{error}</p>}

        {!loading && generated && (
          <div className="border-t pt-4 space-y-4">
            <h3 className="text-xl font-bold">{generated.title}</h3>
            <p className="text-stone-600">{generated.description}</p>
            <div>
              <h4 className="font-semibold mb-1">{tRecipe("ingredients")}</h4>
              <ul className="space-y-1">
                {generated.ingredients.map((ing, i) => (
                  <li key={i}>
                    {ing.amount} {ing.unit} {ing.name}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-1">{tRecipe("instructions")}</h4>
              <ol className="space-y-1 list-decimal list-inside">
                {generated.instructions.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
            {saveError && <p className="text-red-500 text-sm">{saveError}</p>}
            <div className="flex gap-3">
              <button
                onClick={saveGenerated}
                disabled={saving}
                className="bg-stone-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-stone-800 disabled:opacity-50 transition-colors flex items-center gap-2"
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
                className="px-4 py-2 border border-stone-200 text-stone-600 rounded-lg text-sm hover:bg-stone-50 transition-colors"
              >
                {t("discard")}
              </button>
            </div>
          </div>
        )}
      </div>

      {loadingSuggestions ? (
        <Spinner label={tCommon("loading")} />
      ) : suggestions.length > 0 ? (
        <div>
          <h2 className="text-lg font-semibold mb-3">{t("fromCollection")}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {suggestions.map((r) => (
              <RecipeCard
                key={r.id}
                recipe={r}
                onToggleFavorite={() => {}}
              />
            ))}
          </div>
        </div>
      ) : (
        <p className="text-sm text-stone-400 text-center py-8">{t("noSuggestionsHint")}</p>
      )}
    </div>
  );
}
