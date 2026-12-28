"use client";

import { useEffect, useState, useCallback } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";

type RecipeOption = {
  id: string;
  title: string;
  imageUrl: string | null;
  tags: { tag: { name: string } }[];
};

export function RecipePicker({
  onSelect,
  onClose,
  error,
}: {
  onSelect: (recipeId: string) => void;
  onClose: () => void;
  /** Adding the chosen recipe failed; shown inside the dialog. */
  error?: string;
}) {
  const t = useTranslations("dashboard");
  const tCal = useTranslations("calendar");
  const tCommon = useTranslations("common");
  const [recipes, setRecipes] = useState<RecipeOption[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const fetchRecipes = useCallback((query: string, signal: AbortSignal) => {
    setLoading(true);
    fetch(`/api/recipes?search=${encodeURIComponent(query)}`, { signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => { setRecipes(data); setFailed(false); setLoading(false); })
      .catch((err) => {
        if ((err as Error).name !== "AbortError") {
          setFailed(true);
          setLoading(false);
        }
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => fetchRecipes(search, controller.signal), 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search, fetchRecipes]);

  // Close on Escape key
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 bg-stone-950/60 flex items-center justify-center z-50"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md mx-4 max-h-[80vh] flex flex-col">
        <div className="p-4 border-b flex justify-between items-center">
          <h3 className="font-semibold">{tCal("pickRecipe")}</h3>
          <button onClick={onClose} aria-label={tCommon("close")} className="text-stone-400 hover:text-stone-600">✕</button>
        </div>
        <div className="p-4 border-b">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("search")}
            aria-label={tCal("searchRecipes")}
            className="w-full border rounded-lg px-3 py-2 text-sm"
            autoFocus
          />
        </div>
        {error && (
          <p role="alert" className="px-4 pt-3 text-sm text-red-500">{error}</p>
        )}
        <div className="overflow-y-auto flex-1 p-2">
          {loading ? (
            <p className="text-center text-sm text-stone-400 py-4">...</p>
          ) : failed ? (
            <p role="alert" className="text-center text-sm text-red-500 py-4">{t("loadError")}</p>
          ) : recipes.length === 0 ? (
            <p className="text-center text-sm text-stone-400 py-4">{t("noRecipes")}</p>
          ) : (
            recipes.map((r) => (
              <button
                key={r.id}
                onClick={() => onSelect(r.id)}
                className="w-full text-left px-3 py-2 rounded-lg hover:bg-stone-50 flex items-center gap-3"
              >
                {r.imageUrl ? (
                  <div className="relative w-10 h-10 flex-shrink-0">
                    <Image src={r.imageUrl} alt="" fill unoptimized className="rounded object-cover" />
                  </div>
                ) : (
                  <div className="w-10 h-10 rounded bg-amber-50 flex items-center justify-center flex-shrink-0">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-5 h-5 text-stone-300">
                      <circle cx="12" cy="12" r="9" /><path d="M8 12h8M12 8v8" />
                    </svg>
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-medium text-sm truncate">{r.title}</p>
                  <p className="text-xs text-stone-400 truncate">
                    {r.tags?.map((tagRel) => tagRel.tag.name).join(", ")}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
