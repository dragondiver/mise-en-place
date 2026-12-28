"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useTranslations } from "next-intl";
import { useCategoryLabel } from "@/lib/use-category-label";
import { translateApiError } from "@/lib/api-errors";
import { request } from "@/lib/client-request";

type Props = {
  initialOrder: string[] | null;
};

export function CategorySortOrder({ initialOrder }: Props) {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const tErr = useTranslations("apiErrors");
  const categoryName = useCategoryLabel();
  const [categories, setCategories] = useState<string[]>(initialOrder ?? []);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragItem = useRef<number | null>(null);
  const dragOverItem = useRef<number | null>(null);
  // For the rollback: the order the server last confirmed, and the newest save.
  const confirmed = useRef<string[] | null>(null);
  const latestSave = useRef(0);

  // Fetch all known categories from ingredients table
  useEffect(() => {
    fetch("/api/categories")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((allCats: string[]) => {
        setCategories((prev) => {
          const existing = new Set(prev);
          const merged = [...prev];
          for (const cat of allCats) {
            if (!existing.has(cat)) merged.push(cat);
          }
          return merged;
        });
      })
      .catch(() => {});
  }, []);

  const saveOrder = useCallback(async (order: string[], before: string[]) => {
    confirmed.current ??= before;
    const save = ++latestSave.current;
    setSaving(true);
    setSaved(false);
    setError(null);
    const res = await request("/api/family", "PUT", { categorySortOrder: order });
    if (res.ok) confirmed.current = order;
    // A newer move is on its way: its answer decides what is shown.
    if (save !== latestSave.current) return;
    setSaving(false);
    if (res.ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } else {
      const back = confirmed.current ?? before;
      // Categories that arrived in the meantime stay at the end.
      setCategories((shown) => [...back, ...shown.filter((c) => !back.includes(c))]);
      setError(translateApiError(tErr, res.code, tCommon("saveFailed")));
    }
  }, [tCommon, tErr]);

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
      saveOrder(updated, prev);
      return updated;
    });
  }, [saveOrder]);

  const moveItem = useCallback((from: number, to: number) => {
    setCategories((prev) => {
      const updated = [...prev];
      const [removed] = updated.splice(from, 1);
      updated.splice(to, 0, removed);
      saveOrder(updated, prev);
      return updated;
    });
  }, [saveOrder]);

  if (categories.length === 0) {
    return <p className="text-sm text-stone-400">{t("categoryOrderEmpty")}</p>;
  }

  return (
    <div className="space-y-1">
      <ul className="space-y-1">
        {categories.map((cat, index) => (
          <li
            key={cat}
            draggable
            onDragStart={() => handleDragStart(index)}
            onDragEnter={() => handleDragEnter(index)}
            onDragEnd={handleDragEnd}
            onDragOver={(e) => e.preventDefault()}
            className="group flex items-center gap-2 bg-stone-50 rounded-lg px-3 py-2 cursor-grab active:cursor-grabbing border border-transparent hover:border-stone-200 select-none"
          >
            <svg className="w-4 h-4 text-stone-300 group-hover:text-stone-400 flex-shrink-0 transition-colors" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="9" cy="6" r="1.5" />
              <circle cx="15" cy="6" r="1.5" />
              <circle cx="9" cy="12" r="1.5" />
              <circle cx="15" cy="12" r="1.5" />
              <circle cx="9" cy="18" r="1.5" />
              <circle cx="15" cy="18" r="1.5" />
            </svg>
            <span className="flex-1 text-sm">{categoryName(cat)}</span>
            <div className="flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
              <button
                type="button"
                disabled={index === 0}
                onClick={() => moveItem(index, index - 1)}
                className="text-stone-400 hover:text-stone-600 disabled:opacity-20 p-0.5"
                aria-label={t("categoryMoveUp", { category: categoryName(cat) })}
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
                aria-label={t("categoryMoveDown", { category: categoryName(cat) })}
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
            </div>
          </li>
        ))}
      </ul>
      {saving && <p className="text-xs text-stone-400 mt-1">{tCommon("loading")}</p>}
      {saved && <p className="text-xs text-green-600 mt-1">{t("categoryOrderSaved")}</p>}
      {error && <p role="alert" className="text-xs text-red-500 mt-1">{error}</p>}
    </div>
  );
}
