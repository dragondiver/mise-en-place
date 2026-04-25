"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useTranslations, useLocale } from "next-intl";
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
  startDate: string;
  endDate: string;
  items: ShoppingItem[];
};

const UNITS = ["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"] as const;
type UnitKey = typeof UNITS[number];
function isUnitKey(u: string): u is UnitKey {
  return (UNITS as readonly string[]).includes(u);
}

type AddItemFormProps = {
  listId: string;
  standards: string[];
  onAdded: () => void;
};

function AddItemForm({ listId, standards, onAdded }: AddItemFormProps) {
  const tCommon = useTranslations("common");
  const tUnits = useTranslations("units");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<UnitKey>("stueck");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const filtered = name.trim()
    ? standards.filter((s) => s.toLowerCase().includes(name.toLowerCase()))
    : standards;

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

  function selectStandard(s: string) {
    setName(s);
    setShowSuggestions(false);
  }

  return (
    <form onSubmit={handleSubmit} className="pt-3 border-t space-y-2">
      <div className="relative">
        <input
          value={name}
          onChange={(e) => { setName(e.target.value); setShowSuggestions(true); }}
          onFocus={() => setShowSuggestions(true)}
          onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
          placeholder="Zutat"
          aria-label="Zutat"
          className="w-full border rounded-lg px-3 py-2 text-sm"
          required
        />
        {showSuggestions && filtered.length > 0 && (
          <ul className="absolute z-10 left-0 right-0 top-full mt-1 bg-white border rounded-lg shadow-lg max-h-40 overflow-y-auto">
            {filtered.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onMouseDown={() => selectStandard(s)}
                  className="w-full text-left px-3 py-2 text-sm hover:bg-stone-50"
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="Menge"
          aria-label="Menge"
          type="number"
          min="0.01"
          step="any"
          className="w-full border rounded-lg px-3 py-2 text-sm"
          required
        />
        <select
          value={unit}
          onChange={(e) => setUnit(e.target.value as UnitKey)}
          aria-label="Einheit"
          className="w-full border rounded-lg px-3 py-2 text-sm"
        >
          {UNITS.map((u) => (
            <option key={u} value={u}>
              {isUnitKey(u) ? tUnits(u) : u}
            </option>
          ))}
        </select>
      </div>
      <button
        type="submit"
        disabled={adding}
        aria-label={tCommon("add")}
        className="w-full bg-stone-900 text-white py-2 rounded-lg text-sm font-medium hover:bg-stone-800 disabled:opacity-50 transition-colors"
      >
        {adding ? tCommon("loading") : `+ ${tCommon("add")}`}
      </button>
      {error && <p className="text-red-500 text-xs">{error}</p>}
    </form>
  );
}

export function ShoppingListView() {
  const t = useTranslations("shopping");
  const tUnits = useTranslations("units");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [generating, setGenerating] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const generatingRef = useRef(false);
  const [categorySortOrder, setCategorySortOrder] = useState<string[] | null>(null);
  const [standards, setStandards] = useState<string[]>([]);

  const fetchLists = useCallback(async () => {
    try {
      const r = await fetch("/api/shopping", { cache: "no-store" });
      if (!r.ok) throw new Error();
      const data: ShoppingList[] = await r.json();
      setLists(data);
      setError(null);
    } catch {
      setError(tCommon("loadFailed"));
    }
  }, [tCommon]);

  useEffect(() => {
    fetchLists().finally(() => setInitialLoading(false));
  }, [fetchLists]);

  useEffect(() => {
    fetch("/api/family")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((data: { categorySortOrder?: string[] | null; shoppingStandards?: string[] | null }) => {
        if (data.categorySortOrder) setCategorySortOrder(data.categorySortOrder);
        if (data.shoppingStandards) setStandards(data.shoppingStandards);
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
        language: locale,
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

  const refreshList = useCallback(
    async (listId: string) => {
      setRefreshingId(listId);
      const res = await fetch(`/api/shopping?id=${listId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: locale }),
      });
      setRefreshingId(null);
      if (res.ok) {
        await fetchLists();
      }
    },
    [fetchLists, locale]
  );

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

  function formatDateRange(start: string, end: string) {
    const s = new Date(start);
    const e = new Date(end);
    return `${s.toLocaleDateString(locale, { day: "numeric", month: "short" })} – ${e.toLocaleDateString(locale, { day: "numeric", month: "short" })}`;
  }

  return (
    <div className="space-y-6">
      <form onSubmit={generate} className="space-y-3">
        <div className="grid grid-cols-[1fr_auto_1fr] gap-2 items-end">
          <div>
            <label className="block text-xs text-stone-500 mb-1" htmlFor="startDate">
              {t("from")}
            </label>
            <input
              id="startDate"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full border rounded-lg px-2 py-2 text-sm"
              required
            />
          </div>
          <span className="text-stone-400 pb-2.5 text-sm select-none">–</span>
          <div>
            <label className="block text-xs text-stone-500 mb-1" htmlFor="endDate">
              {t("to")}
            </label>
            <input
              id="endDate"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full border rounded-lg px-2 py-2 text-sm"
              required
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={generating}
          aria-busy={generating}
          aria-label={generating ? tCommon("loading") : t("generate")}
          className="w-full bg-stone-900 text-white px-4 py-2 rounded-lg hover:bg-stone-800 disabled:opacity-50 font-medium"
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

      {initialLoading ? (
        <Spinner label={tCommon("loading")} />
      ) : lists.length === 0 && !error ? (
        <div className="py-14 text-center space-y-2">
          <p className="text-sm font-medium text-stone-600">{t("noLists")}</p>
          <p className="text-sm text-stone-400">{t("noListsHint")}</p>
        </div>
      ) : null}

      {lists.map((list) => {
        const grouped = list.items.reduce<Record<string, ShoppingItem[]>>((acc, item) => {
          const cat = item.ingredient.category;
          (acc[cat] ??= []).push(item);
          return acc;
        }, {});

        const remaining = list.items.filter((i) => !i.checked).length;
        const total = list.items.length;
        const isRefreshing = refreshingId === list.id;

        return (
          <div key={list.id} className="bg-white rounded-xl border p-4 overflow-hidden">
            <div className="flex flex-wrap justify-between items-start gap-x-2 gap-y-1 mb-3">
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold truncate">{list.name}</h3>
                <p className="text-xs text-stone-400">
                  {formatDateRange(list.startDate, list.endDate)}
                </p>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <span className="text-xs text-stone-400 whitespace-nowrap">
                  {remaining}/{total} {t("remaining")}
                </span>
                <button
                  onClick={() => refreshList(list.id)}
                  disabled={isRefreshing}
                  aria-label={t("refresh")}
                  className="p-1 text-stone-300 hover:text-indigo-500 disabled:opacity-50"
                  title={t("refresh")}
                >
                  <svg className={`w-4 h-4 ${isRefreshing ? "animate-spin" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M23 4v6h-6" /><path d="M1 20v-6h6" /><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                  </svg>
                </button>
                <button
                  onClick={() => deleteList(list.id)}
                  aria-label={tCommon("delete")}
                  className="text-stone-300 hover:text-red-500 text-sm"
                >
                  ✕
                </button>
              </div>
            </div>
            <AddItemForm listId={list.id} standards={standards} onAdded={fetchLists} />
            <div className="mt-3">
            {Object.entries(grouped)
              .sort(([a], [b]) => {
                if (!categorySortOrder) return a.localeCompare(b);
                const idxA = categorySortOrder.indexOf(a);
                const idxB = categorySortOrder.indexOf(b);
                if (idxA === -1 && idxB === -1) return a.localeCompare(b);
                if (idxA === -1) return 1;
                if (idxB === -1) return -1;
                return idxA - idxB;
              })
              .map(([category, catItems]) => (
              <div key={category} className="mb-3">
                <h4 className="text-xs font-semibold text-stone-400 uppercase mb-1">{category}</h4>
                {[...catItems].sort((a, b) => Number(a.checked) - Number(b.checked)).map((item) => (
                  <div key={item.id} className="flex items-center gap-2 py-1">
                    <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={() => toggleCheck(list.id, item.id, item.checked)}
                        className="rounded flex-shrink-0"
                      />
                      <span className={`min-w-0 break-words ${item.checked ? "line-through text-stone-400" : ""}`}>
                        {Number(item.amount) % 1 === 0
                          ? Number(item.amount)
                          : Number(item.amount).toFixed(1)}{" "}
                        {isUnitKey(item.unit) ? tUnits(item.unit) : item.unit}{" "}
                        {item.ingredient.name}
                      </span>
                    </label>
                    <button
                      onClick={() => deleteItem(list.id, item.id)}
                      aria-label={`${item.ingredient.name} entfernen`}
                      className="text-stone-300 hover:text-red-500 text-sm flex-shrink-0"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
