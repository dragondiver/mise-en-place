"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { useTranslations } from "next-intl";
import { Spinner } from "./Spinner";

type Ingredient = {
  id: string;
  name: string;
  category: string;
};

type PantryItem = {
  id: string;
  amount: string | null;
  unit: string | null;
  ingredient: Ingredient;
};

const UNITS = ["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"] as const;
type UnitKey = typeof UNITS[number];

function isUnitKey(u: string | null): u is UnitKey {
  return u !== null && (UNITS as readonly string[]).includes(u);
}

export function PantryList() {
  const t = useTranslations("pantry");
  const tCommon = useTranslations("common");
  const tUnits = useTranslations("units");
  const [items, setItems] = useState<PantryItem[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [loadingItems, setLoadingItems] = useState(true);

  // Fetch only — caller is responsible for setLoadingItems(true) beforehand
  // (kept out of here so the mount effect below never calls setState synchronously).
  const fetchItems = useCallback(async () => {
    fetch("/api/pantry")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((data: PantryItem[]) => {
        setItems(data);
        setError(null);
        setLoadingItems(false);
      })
      .catch(() => { setError(tCommon("loadFailed")); setLoadingItems(false); });
  }, [tCommon]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setAdding(true);
    const res = await fetch("/api/pantry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ingredientName: name.trim() }),
    });
    if (res.ok) {
      setName("");
      setLoadingItems(true);
      fetchItems();
    } else {
      setError(tCommon("saveFailed"));
    }
    setAdding(false);
  }

  const removeItem = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/pantry?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        setLoadingItems(true);
        fetchItems();
      } else {
        setError(tCommon("loadFailed"));
      }
    },
    [fetchItems, tCommon],
  );

  const grouped = useMemo(
    () =>
      items.reduce<Record<string, PantryItem[]>>((acc, item) => {
        const cat = item.ingredient.category;
        (acc[cat] ??= []).push(item);
        return acc;
      }, {}),
    [items]
  );

  return (
    <div className="space-y-6">
      <form onSubmit={addItem} className="flex gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("addItem")}
          aria-label={t("addItem")}
          className="flex-1 border rounded-lg px-4 py-2"
        />
        <button
          type="submit"
          disabled={adding}
          aria-label={t("addItem")}
          className="bg-stone-900 text-white px-4 py-2 rounded-lg hover:bg-stone-800 disabled:opacity-50 font-medium"
        >
          +
        </button>
      </form>

      {error && <p className="text-red-500 text-sm">{error}</p>}

      {loadingItems ? (
        <Spinner label={tCommon("loading")} />
      ) : items.length === 0 ? (
        !error && <p className="text-stone-500 text-center py-8">{t("empty")}</p>
      ) : (
        Object.entries(grouped).map(([category, catItems]) => (
          <div key={category}>
            <h3 className="text-sm font-semibold text-stone-500 uppercase mb-2">{category}</h3>
            <div className="space-y-1">
              {catItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between bg-white rounded-lg px-4 py-2 border"
                >
                  <span>{item.ingredient.name}</span>
                  <div className="flex items-center gap-2">
                    {item.amount && (
                      <span className="text-sm text-stone-400">
                        {Number(item.amount)}{" "}
                        {isUnitKey(item.unit) ? tUnits(item.unit) : item.unit}
                      </span>
                    )}
                    <button
                      onClick={() => removeItem(item.id)}
                      aria-label={t("removeItem", { name: item.ingredient.name })}
                      className="text-stone-300 hover:text-red-500"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
