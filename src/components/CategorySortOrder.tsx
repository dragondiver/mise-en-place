"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useTranslations } from "next-intl";

type Props = {
  initialOrder: string[] | null;
};

export function CategorySortOrder({ initialOrder }: Props) {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const [categories, setCategories] = useState<string[]>(initialOrder ?? []);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragItem = useRef<number | null>(null);
  const dragOverItem = useRef<number | null>(null);

  // Fetch all known categories from existing shopping lists
  useEffect(() => {
    fetch("/api/shopping")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((lists: { items: { ingredient: { category: string } }[] }[]) => {
        const allCats = new Set<string>();
        for (const list of lists) {
          for (const item of list.items) {
            allCats.add(item.ingredient.category);
          }
        }
        // Merge: keep existing order, append new categories at end
        setCategories((prev) => {
          const existing = new Set(prev);
          const merged = [...prev];
          for (const cat of allCats) {
            if (!existing.has(cat)) merged.push(cat);
          }
          return merged;
        });
      })
      .catch(() => {
        // Non-critical — user can still reorder what they have
      });
  }, []);

  const saveOrder = useCallback(async (order: string[]) => {
    setSaving(true);
    setSaved(false);
    setError(null);
    const res = await fetch("/api/family", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ categorySortOrder: order }),
    });
    setSaving(false);
    if (res.ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } else {
      setError(tCommon("saveFailed"));
    }
  }, [tCommon]);

  const handleDragStart = useCallback((index: number) => {
    dragItem.current = index;
  }, []);

  const handleDragEnter = useCallback((index: number) => {
    dragOverItem.current = index;
  }, []);

  const handleDragEnd = useCallback(() => {
    if (dragItem.current === null || dragOverItem.current === null) return;
    if (dragItem.current === dragOverItem.current) {
      dragItem.current = null;
      dragOverItem.current = null;
      return;
    }

    setCategories((prev) => {
      const updated = [...prev];
      const [removed] = updated.splice(dragItem.current!, 1);
      updated.splice(dragOverItem.current!, 0, removed);
      dragItem.current = null;
      dragOverItem.current = null;
      saveOrder(updated);
      return updated;
    });
  }, [saveOrder]);

  const moveItem = useCallback((from: number, to: number) => {
    setCategories((prev) => {
      const updated = [...prev];
      const [removed] = updated.splice(from, 1);
      updated.splice(to, 0, removed);
      saveOrder(updated);
      return updated;
    });
  }, [saveOrder]);

  if (categories.length === 0) {
    return <p className="text-sm text-stone-400">{t("categoryOrderEmpty")}</p>;
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-stone-400">{t("categoryOrderHint")}</p>
      <ul className="space-y-1">
        {categories.map((cat, index) => (
          <li
            key={cat}
            draggable
            onDragStart={() => handleDragStart(index)}
            onDragEnter={() => handleDragEnter(index)}
            onDragEnd={handleDragEnd}
            onDragOver={(e) => e.preventDefault()}
            className="flex items-center gap-2 bg-stone-50 rounded-lg px-3 py-2 cursor-grab active:cursor-grabbing border border-transparent hover:border-stone-200 select-none"
          >
            {/* Drag handle */}
            <svg className="w-4 h-4 text-stone-400 flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="9" cy="6" r="1.5" />
              <circle cx="15" cy="6" r="1.5" />
              <circle cx="9" cy="12" r="1.5" />
              <circle cx="15" cy="12" r="1.5" />
              <circle cx="9" cy="18" r="1.5" />
              <circle cx="15" cy="18" r="1.5" />
            </svg>
            <span className="flex-1 text-sm">{cat}</span>
            <div className="flex gap-1">
              <button
                type="button"
                disabled={index === 0}
                onClick={() => moveItem(index, index - 1)}
                className="text-stone-400 hover:text-stone-600 disabled:opacity-20 p-0.5"
                aria-label={`${cat} nach oben`}
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M18 15l-6-6-6 6" />
                </svg>
              </button>
              <button
                type="button"
                disabled={index === categories.length - 1}
                onClick={() => moveItem(index, index + 1)}
                className="text-stone-400 hover:text-stone-600 disabled:opacity-20 p-0.5"
                aria-label={`${cat} nach unten`}
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
            </div>
          </li>
        ))}
      </ul>
      {saving && <p className="text-xs text-stone-400">{tCommon("loading")}</p>}
      {saved && <p className="text-xs text-green-600">{t("categoryOrderSaved")}</p>}
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}
