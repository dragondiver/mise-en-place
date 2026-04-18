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
}: {
  onSelect: (recipeId: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("dashboard");
  const [recipes, setRecipes] = useState<RecipeOption[]>([]);
  const [search, setSearch] = useState("");

  const fetchRecipes = useCallback((query: string) => {
    fetch(`/api/recipes?search=${encodeURIComponent(query)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then(setRecipes)
      .catch(() => setRecipes([]));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => fetchRecipes(search), 200);
    return () => clearTimeout(timer);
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
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[80vh] flex flex-col">
        <div className="p-4 border-b flex justify-between items-center">
          <h3 className="font-semibold">Rezept wählen</h3>
          <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600">✕</button>
        </div>
        <div className="p-4 border-b">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("search")}
            aria-label="Search recipes"
            className="w-full border rounded-lg px-3 py-2 text-sm"
            autoFocus
          />
        </div>
        <div className="overflow-y-auto flex-1 p-2">
          {recipes.map((r) => (
            <button
              key={r.id}
              onClick={() => onSelect(r.id)}
              className="w-full text-left px-3 py-2 rounded-lg hover:bg-gray-100 flex items-center gap-3"
            >
              {r.imageUrl ? (
                <div className="relative w-10 h-10 flex-shrink-0">
                  <Image src={r.imageUrl} alt="" fill className="rounded object-cover" />
                </div>
              ) : (
                <div className="w-10 h-10 rounded bg-indigo-50 flex items-center justify-center flex-shrink-0">🍽️</div>
              )}
              <div className="min-w-0">
                <p className="font-medium text-sm truncate">{r.title}</p>
                <p className="text-xs text-gray-400 truncate">
                  {r.tags?.map((t) => t.tag.name).join(", ")}
                </p>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
