"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useTranslations } from "next-intl";
import { Spinner } from "./Spinner";

type Ingredient = { id: string; name: string; category: string };

type ShoppingItem = {
  id: string;
  amount: string;
  unit: string;
  checked: boolean;
  isDynamic: boolean;
  ingredient: Ingredient;
};

type ShoppingList = {
  id: string;
  name: string;
  items: ShoppingItem[];
};

const UNITS = ["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"] as const;
type UnitKey = typeof UNITS[number];
function isUnitKey(u: string): u is UnitKey {
  return (UNITS as readonly string[]).includes(u);
}

type AddItemFormProps = {
  listId: string;
  onAdded: () => void;
};

function AddItemForm({ listId, onAdded }: AddItemFormProps) {
  const tCommon = useTranslations("common");
  const tUnits = useTranslations("units");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<UnitKey>("stueck");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !amount) return;
    setAdding(true);
    setError(null);
    const res = await fetch(`/api/shopping/${listId}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ingredientName: name.trim(),
        amount: Number(amount),
        unit,
      }),
    });
    setAdding(false);
    if (res.ok) {
      setName("");
      setAmount("");
      onAdded();
    } else {
      setError(tCommon("saveFailed"));
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap gap-2 mt-3 pt-3 border-t">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Zutat"
        aria-label="Zutat"
        className="flex-1 border rounded px-2 py-1 text-sm min-w-[120px]"
        required
      />
      <input
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        placeholder="Menge"
        aria-label="Menge"
        type="number"
        min="0.01"
        step="any"
        className="w-20 border rounded px-2 py-1 text-sm"
        required
      />
      <select
        value={unit}
        onChange={(e) => setUnit(e.target.value as UnitKey)}
        aria-label="Einheit"
        className="border rounded px-2 py-1 text-sm"
      >
        {UNITS.map((u) => (
          <option key={u} value={u}>
            {isUnitKey(u) ? tUnits(u) : u}
          </option>
        ))}
      </select>
      <button
        type="submit"
        disabled={adding}
        aria-label={tCommon("add")}
        className="bg-indigo-600 text-white px-3 py-1 rounded hover:bg-indigo-700 disabled:opacity-50 text-sm"
      >
        +
      </button>
      {error && <p className="w-full text-red-500 text-xs">{error}</p>}
    </form>
  );
}

export function ShoppingListView() {
  const t = useTranslations("shopping");
  const tUnits = useTranslations("units");
  const tCommon = useTranslations("common");
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const generatingRef = useRef(false);
  const [categorySortOrder, setCategorySortOrder] = useState<string[] | null>(null);

  const fetchLists = useCallback(() => {
    setLoading(true);
    fetch("/api/shopping")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((data: ShoppingList[]) => { setLists(data); setError(null); setLoading(false); })
      .catch(() => { setError(tCommon("loadFailed")); setLoading(false); });
  }, [tCommon]);

  useEffect(() => {
    fetchLists();
  }, [fetchLists]);

  useEffect(() => {
    fetch("/api/family")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((data: { categorySortOrder?: string[] | null }) => {
        if (data.categorySortOrder) setCategorySortOrder(data.categorySortOrder);
      })
      .catch(() => { /* non-critical */ });
  }, []);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    if (!startDate || !endDate || generatingRef.current) return;
    generatingRef.current = true;
    setGenerating(true);
    setGenerateError(null);
    const res = await fetch("/api/shopping", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate,
        endDate,
        name: `${t("title")} ${startDate}`,
      }),
    });
    generatingRef.current = false;
    setGenerating(false);
    if (res.ok) {
      fetchLists();
    } else {
      setGenerateError(tCommon("saveFailed"));
    }
  }

  const toggleCheck = useCallback(
    async (listId: string, itemId: string, checked: boolean) => {
      // Optimistic update
      setLists((prev) =>
        prev.map((list) =>
          list.id !== listId
            ? list
            : {
                ...list,
                items: list.items.map((item) =>
                  item.id === itemId ? { ...item, checked: !checked } : item
                ),
              }
        )
      );
      const res = await fetch(`/api/shopping/${listId}/items`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId, checked: !checked }),
      });
      if (!res.ok) {
        // Revert on failure
        fetchLists();
      }
    },
    [fetchLists]
  );

  const deleteList = useCallback(
    async (listId: string) => {
      setLists((prev) => prev.filter((l) => l.id !== listId));
      const res = await fetch(`/api/shopping?id=${listId}`, { method: "DELETE" });
      if (!res.ok) {
        fetchLists();
      }
    },
    [fetchLists]
  );

  const deleteItem = useCallback(
    async (listId: string, itemId: string) => {
      // Optimistic update
      setLists((prev) =>
        prev.map((list) =>
          list.id !== listId
            ? list
            : { ...list, items: list.items.filter((item) => item.id !== itemId) }
        )
      );
      const res = await fetch(`/api/shopping/${listId}/items?itemId=${itemId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        fetchLists();
      }
    },
    [fetchLists]
  );

  return (
    <div className="space-y-6">
      <form onSubmit={generate} className="flex flex-wrap gap-3 items-end">
        <div>
          <label className="block text-sm text-stone-500 mb-1" htmlFor="startDate">
            {t("from")}
          </label>
          <input
            id="startDate"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="border rounded-lg px-3 py-2"
            required
          />
        </div>
        <div>
          <label className="block text-sm text-stone-500 mb-1" htmlFor="endDate">
            {t("to")}
          </label>
          <input
            id="endDate"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="border rounded-lg px-3 py-2"
            required
          />
        </div>
        <button
          type="submit"
          disabled={generating}
          aria-busy={generating}
          aria-label={generating ? tCommon("loading") : t("generate")}
          className="bg-indigo-600 text-white px-4 py-2 rounded-lg hover:bg-indigo-700 disabled:opacity-50"
        >
          {generating && (
            <svg className="w-4 h-4 animate-spin inline-block mr-1" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-20" />
              <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
          )}
          {generating ? tCommon("loading") : t("generate")}
        </button>
      </form>

      {generateError && <p className="text-red-500 text-sm">{generateError}</p>}
      {error && <p className="text-red-500 text-sm">{error}</p>}

      {loading ? (
        <Spinner label={tCommon("loading")} />
      ) : lists.length === 0 && !error ? (
        <p className="text-stone-500 text-center py-8">{t("noLists")}</p>
      ) : null}

      {lists.map((list) => {
        const grouped = list.items.reduce<Record<string, ShoppingItem[]>>((acc, item) => {
          const cat = item.ingredient.category;
          (acc[cat] ??= []).push(item);
          return acc;
        }, {});

        const remaining = list.items.filter((i) => !i.checked).length;
        const total = list.items.length;

        return (
          <div key={list.id} className="bg-white rounded-xl border p-4">
            <div className="flex justify-between items-center mb-3">
              <h3 className="font-semibold">{list.name}</h3>
              <div className="flex items-center gap-3">
                <span className="text-sm text-stone-400">
                  {remaining}/{total} {t("remaining")}
                </span>
                <button
                  onClick={() => deleteList(list.id)}
                  aria-label={tCommon("delete")}
                  className="text-stone-300 hover:text-red-500 text-sm"
                >
                  ✕
                </button>
              </div>
            </div>
            {Object.entries(grouped)
              .sort(([a], [b]) => {
                if (!categorySortOrder) return a.localeCompare(b);
                const idxA = categorySortOrder.indexOf(a);
                const idxB = categorySortOrder.indexOf(b);
                // Unknown categories go to end, sorted alphabetically
                if (idxA === -1 && idxB === -1) return a.localeCompare(b);
                if (idxA === -1) return 1;
                if (idxB === -1) return -1;
                return idxA - idxB;
              })
              .map(([category, catItems]) => (
              <div key={category} className="mb-3">
                <h4 className="text-xs font-semibold text-stone-400 uppercase mb-1">{category}</h4>
                {catItems.map((item) => (
                  <div key={item.id} className="flex items-center gap-2 py-1">
                    <label className="flex items-center gap-2 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={() => toggleCheck(list.id, item.id, item.checked)}
                        className="rounded"
                      />
                      <span className={item.checked ? "line-through text-stone-400" : ""}>
                        {Number(item.amount) % 1 === 0
                          ? Number(item.amount)
                          : Number(item.amount).toFixed(1)}{" "}
                        {isUnitKey(item.unit) ? tUnits(item.unit) : item.unit}{" "}
                        {item.ingredient.name}
                      </span>
                    </label>
                    {!item.isDynamic && (
                      <button
                        onClick={() => deleteItem(list.id, item.id)}
                        aria-label={`${item.ingredient.name} entfernen`}
                        className="text-stone-300 hover:text-red-500 text-sm flex-shrink-0"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ))}
            <AddItemForm listId={list.id} onAdded={fetchLists} />
          </div>
        );
      })}
    </div>
  );
}
