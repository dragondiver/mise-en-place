"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Spinner } from "./Spinner";
import { UNITS, isUnit, type Unit } from "@/lib/units";
import { useCategoryLabel } from "@/lib/use-category-label";
import { useUnitLabel } from "@/lib/use-unit-label";
import { translateApiError } from "@/lib/api-errors";
import { request } from "@/lib/client-request";
import { formatAmount } from "@/lib/format-amount";

function fmtIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}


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

/** How long a ticked row stays in place, so a wrong tap can be taken back. */
const HIDE_BOUGHT_AFTER_MS = 600;

type PendingDelete = {
  listId: string;
  itemId: string;
  item: ShoppingItem;
  /** Position in der Liste beim Löschen, damit "Rückgängig" den Eintrag an dieselbe Stelle setzt. */
  index: number;
  timeoutId: ReturnType<typeof setTimeout>;
};

function deleteItemRequest(listId: string, itemId: string, keepalive = false): Promise<Response> {
  return fetch(`/api/shopping/${listId}/items?itemId=${itemId}`, { method: "DELETE", keepalive });
}

type AddItemFormProps = {
  listId: string;
  standards: string[];
  onAdded: () => void;
};

function AddItemForm({ listId, standards, onAdded }: AddItemFormProps) {
  const tCommon = useTranslations("common");
  const tErr = useTranslations("apiErrors");
  const tUnits = useTranslations("units");
  const tRecipe = useTranslations("recipe");
  const tShopping = useTranslations("shopping");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<Unit>("stueck");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const filtered = name.trim()
    ? standards.filter((s) => s.toLowerCase().includes(name.toLowerCase()))
    : standards;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setAdding(true);
    setError(null);
    const res = await request(`/api/shopping/${listId}/items`, "POST", {
      ingredientName: name.trim(),
      amount: amount ? Number(amount) : 0,
      unit,
    });
    setAdding(false);
    if (res.ok) {
      setName("");
      setAmount("");
      onAdded();
    } else {
      setError(translateApiError(tErr, res.code, tCommon("saveFailed")));
    }
  }

  function selectStandard(s: string) {
    setName(s);
    setShowSuggestions(false);
  }

  return (
    <form onSubmit={handleSubmit} className="pt-3 space-y-2">
      <div className="relative">
        <input
          value={name}
          onChange={(e) => { setName(e.target.value); setShowSuggestions(true); }}
          onFocus={() => setShowSuggestions(true)}
          onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
          placeholder={tRecipe("ingredientName")}
          aria-label={tRecipe("ingredientName")}
          className="w-full border rounded-lg px-3 py-2 text-sm"
          required
        />
        {showSuggestions && filtered.length > 0 && (
          <ul className="absolute z-10 left-0 right-0 top-full mt-1 bg-white border rounded-lg shadow-lg max-h-40 overflow-y-auto">
            {filtered.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onPointerDown={() => selectStandard(s)}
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
          placeholder={tRecipe("ingredientAmount")}
          aria-label={tRecipe("ingredientAmount")}
          type="number"
          min="0"
          step="any"
          className="w-full border rounded-lg px-3 py-2 text-sm"
        />
        <select
          value={unit}
          onChange={(e) => setUnit(e.target.value as Unit)}
          aria-label={tShopping("scan.itemUnit")}
          className="w-full border rounded-lg px-3 py-2 text-sm"
        >
          {UNITS.map((u) => (
            <option key={u} value={u}>
              {isUnit(u) ? tUnits(u) : u}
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

type ScanItem = { name: string; amount: number; unit: string };

export function ShoppingListView() {
  const t = useTranslations("shopping");
  const categoryName = useCategoryLabel();
  const tUnits = useTranslations("units");
  const unitLabel = useUnitLabel();
  const tCommon = useTranslations("common");
  const tErr = useTranslations("apiErrors");
  const locale = useLocale();
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [days, setDays] = useState(7);
  const [generating, setGenerating] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  // Fehlgeschlagene Haken und Löschungen. Eigener Zustand: fetchLists leert `error`.
  const [actionError, setActionError] = useState<string | null>(null);
  const generatingRef = useRef(false);
  const [categorySortOrder, setCategorySortOrder] = useState<string[] | null>(null);
  const [standards, setStandards] = useState<string[]>([]);

  // Ticked rows leave the list and wait in the collapsed "bought" section.
  const [showBought, setShowBought] = useState(false);
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const leavingTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  // Delete safety state
  const [pendingDeletes, setPendingDeletes] = useState<PendingDelete[]>([]);
  const [removedItems, setRemovedItems] = useState<Omit<PendingDelete, "timeoutId">[]>([]);
  const [confirmDeleteListId, setConfirmDeleteListId] = useState<string | null>(null);

  // Add form collapse state (expanded for one list at a time)
  const [expandedAddFormId, setExpandedAddFormId] = useState<string | null>(null);
  // Die Ref ist die Wahrheit für offene Löschungen und wird sofort gesetzt, nicht
  // über einen Effekt: Timer, Rückgängig, Verlassen der Seite und fetchLists
  // lesen sie alle, und jede Löschung darf genau einmal rausgehen.
  const pendingDeletesRef = useRef<PendingDelete[]>([]);
  // Löschungen, die gesendet sind und noch keine Antwort haben: Ein Neuladen in
  // dieser Zeit soll den Eintrag nicht zurückbringen.
  const inFlightDeletesRef = useRef(new Set<string>());

  // Beim Verlassen der Seite (Unmount) und beim Schließen des Tabs (pagehide)
  // gehen offene Löschungen sofort raus. keepalive lässt die Anfrage die Seite
  // überleben. Strict Mode ruft den Cleanup im Dev einmal ohne echten Abschied
  // auf: Dann ist die Liste leer, oder sie ist nach dem Senden schon geleert.
  const flushPendingDeletes = useCallback(() => {
    const open = pendingDeletesRef.current;
    if (open.length === 0) return;
    pendingDeletesRef.current = [];
    setPendingDeletes([]);
    setRemovedItems((prev) => [...prev, ...open.map(({ listId, itemId, item, index }) => ({ listId, itemId, item, index }))]);
    for (const p of open) {
      clearTimeout(p.timeoutId);
      inFlightDeletesRef.current.add(p.itemId);
      deleteItemRequest(p.listId, p.itemId, true)
        .catch(() => { /* Seite ist weg oder offline, nichts mehr zu tun */ })
        .finally(() => inFlightDeletesRef.current.delete(p.itemId));
    }
  }, []);

  useEffect(() => {
    window.addEventListener("pagehide", flushPendingDeletes);
    return () => {
      window.removeEventListener("pagehide", flushPendingDeletes);
      flushPendingDeletes();
    };
  }, [flushPendingDeletes]);

  // Scan state
  const [scanningListId, setScanningListId] = useState<string | null>(null);
  const [scanItems, setScanItems] = useState<ScanItem[] | null>(null);
  const [editedScanItems, setEditedScanItems] = useState<ScanItem[]>([]);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isAddingAll, setIsAddingAll] = useState(false);
  const addingAllRef = useRef(false);
  const [scanListId, setScanListId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync scanItems → editedScanItems when modal opens, during render so
  // there's no stale-items flash before the effect would otherwise run.
  const [prevScanItems, setPrevScanItems] = useState(scanItems);
  if (scanItems !== prevScanItems) {
    setPrevScanItems(scanItems);
    if (scanItems !== null) setEditedScanItems(scanItems.map((item) => ({ ...item })));
  }

  function updateScanItem(index: number, field: keyof ScanItem, value: string | number) {
    setEditedScanItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
    );
  }

  function removeScanItem(index: number) {
    setEditedScanItems((prev) => prev.filter((_, i) => i !== index));
  }

  const fetchLists = useCallback(() => {
    return fetch("/api/shopping", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((data: ShoppingList[]) => {
        // Einträge mit offener oder unterwegs befindlicher Löschung bleiben draußen,
        // sonst tauchen sie nach einem Neuladen wieder auf.
        const hidden = new Set([
          ...pendingDeletesRef.current.map((p) => p.itemId),
          ...inFlightDeletesRef.current,
        ]);
        setLists(hidden.size === 0 ? data : data.map((l) => ({ ...l, items: l.items.filter((i) => !hidden.has(i.id)) })));
        setError(null);
      })
      .catch(() => setError(tCommon("loadFailed")));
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

  async function doGenerate() {
    if (generatingRef.current) return;
    generatingRef.current = true;
    setGenerating(true);
    setGenerateError(null);
    const today = new Date();
    const startDate = fmtIso(today);
    const endDay = new Date(today);
    endDay.setDate(today.getDate() + (days - 1));
    const endDate = fmtIso(endDay);
    const res = await request("/api/shopping", "POST", {
      startDate,
      endDate,
      name: `${t("title")} ${startDate}`,
      language: locale,
    });
    generatingRef.current = false;
    setGenerating(false);
    if (res.ok) {
      fetchLists();
    } else {
      setGenerateError(translateApiError(tErr, res.code, tCommon("saveFailed")));
    }
  }

  function generate(e: React.FormEvent) {
    e.preventDefault();
    doGenerate();
  }

  const refreshList = useCallback(
    async (listId: string) => {
      setRefreshingId(listId);
      setError(null);
      const res = await fetch(`/api/shopping?id=${listId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: locale }),
      }).catch(() => null);
      setRefreshingId(null);
      if (res?.ok) {
        await fetchLists();
      } else {
        const data = await res?.json().catch(() => ({})) as { error?: unknown } | undefined;
        setError(translateApiError(tErr, data?.error, t("refreshFailed")));
      }
    },
    [fetchLists, locale, t, tErr]
  );

  const toggleCheck = useCallback(
    async (listId: string, itemId: string, checked: boolean) => {
      const setChecked = (value: boolean) =>
        setLists((prev) =>
          prev.map((list) =>
            list.id !== listId
              ? list
              : { ...list, items: list.items.map((item) => (item.id === itemId ? { ...item, checked: value } : item)) }
          )
        );
      const setIsLeaving = (value: boolean) => {
        clearTimeout(leavingTimers.current.get(itemId));
        leavingTimers.current.delete(itemId);
        if (value) leavingTimers.current.set(itemId, setTimeout(() => setIsLeaving(false), HIDE_BOUGHT_AFTER_MS));
        setLeaving((prev) => {
          const next = new Set(prev);
          if (value) next.add(itemId);
          else next.delete(itemId);
          return next;
        });
      };
      setActionError(null);
      setChecked(!checked); // Optimistic update
      setIsLeaving(!checked);
      const res = await request(`/api/shopping/${listId}/items`, "PATCH", { itemId, checked: !checked });
      if (!res.ok) {
        // Erst selbst zurücksetzen: offline schlägt auch das Neuladen fehl.
        setChecked(checked);
        setIsLeaving(false);
        setActionError(translateApiError(tErr, res.code, tCommon("saveFailed")));
        fetchLists();
      }
    },
    [fetchLists, tCommon, tErr]
  );

  // Shows inline confirm; actual deletion happens in doDeleteList
  const deleteList = useCallback((listId: string) => {
    setConfirmDeleteListId(listId);
  }, []);

  const doDeleteList = useCallback(
    async (listId: string) => {
      const index = lists.findIndex((l) => l.id === listId);
      const removed = lists[index];
      setActionError(null);
      setLists((prev) => prev.filter((l) => l.id !== listId));
      const res = await request(`/api/shopping?id=${listId}`, "DELETE");
      if (!res.ok) {
        setLists((prev) => {
          if (!removed || prev.some((l) => l.id === listId)) return prev;
          const next = [...prev];
          next.splice(index, 0, removed);
          return next;
        });
        setActionError(translateApiError(tErr, res.code, tCommon("deleteFailed")));
        fetchLists();
      }
    },
    [fetchLists, lists, tCommon, tErr]
  );

  // Genau einmal und an der alten Stelle: Ein Neuladen hat den Eintrag nicht zurückgebracht,
  // und falls er doch in der Liste steht, bleibt er einfach.
  const restoreItem = useCallback(({ listId, item, index }: Pick<PendingDelete, "listId" | "item" | "index">) => {
    setLists((prev) =>
      prev.map((list) => {
        if (list.id !== listId || list.items.some((i) => i.id === item.id)) return list;
        const items = [...list.items];
        items.splice(Math.min(Math.max(index, 0), items.length), 0, item);
        return { ...list, items };
      })
    );
  }, []);

  // Optimistic removal with 5-second undo window
  const deleteItem = useCallback(
    (listId: string, item: ShoppingItem) => {
      const index = lists.find((l) => l.id === listId)?.items.findIndex((i) => i.id === item.id) ?? -1;
      setLists((prev) =>
        prev.map((list) =>
          list.id !== listId
            ? list
            : { ...list, items: list.items.filter((i) => i.id !== item.id) }
        )
      );

      const timeoutId = setTimeout(async () => {
        // Nur senden, wenn die Löschung noch offen ist (Verlassen der Seite oder Rückgängig war schneller).
        if (!pendingDeletesRef.current.some((p) => p.itemId === item.id)) return;
        pendingDeletesRef.current = pendingDeletesRef.current.filter((p) => p.itemId !== item.id);
        setPendingDeletes(pendingDeletesRef.current);
        setRemovedItems((prev) => [...prev, { listId, itemId: item.id, item, index }]);
        inFlightDeletesRef.current.add(item.id);
        setActionError(null);
        let ok = false;
        try {
          ok = (await deleteItemRequest(listId, item.id)).ok;
        } catch {
          ok = false;
        }
        inFlightDeletesRef.current.delete(item.id);
        if (!ok) {
          // Der Eintrag ist nicht weg: raus aus "entfernt", zurück in die Liste (#401).
          setRemovedItems((prev) => prev.filter((p) => p.itemId !== item.id));
          restoreItem({ listId, item, index });
          setActionError(tCommon("deleteFailed"));
          fetchLists();
        }
      }, 5000);

      pendingDeletesRef.current = [...pendingDeletesRef.current, { listId, itemId: item.id, item, index, timeoutId }];
      setPendingDeletes(pendingDeletesRef.current);
    },
    [fetchLists, lists, restoreItem, tCommon]
  );

  const undoItemDelete = useCallback((itemId: string) => {
    const pending = pendingDeletesRef.current.find((p) => p.itemId === itemId);
    if (!pending) return;
    clearTimeout(pending.timeoutId);
    pendingDeletesRef.current = pendingDeletesRef.current.filter((p) => p.itemId !== itemId);
    setPendingDeletes(pendingDeletesRef.current);
    restoreItem(pending);
  }, [restoreItem]);

  async function handleScan(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setScanningListId(scanListId);
    setScanError(null);

    try {
      const reader = new FileReader();
      const imageBase64 = await new Promise<string>((resolve, reject) => {
        reader.onload = () => {
          const result = reader.result as string;
          resolve(result.split(",")[1]);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const mediaType = file.type as "image/jpeg" | "image/png" | "image/webp";

      const res = await fetch("/api/shopping/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64, mediaType }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: unknown };
        setScanError(translateApiError(tErr, data.error, t("scan.errorTitle")));
        return;
      }

      const data = await res.json();
      setScanItems(data.items);
    } catch {
      setScanError(t("scan.errorTitle"));
    } finally {
      setScanningListId(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleAddAll() {
    if (addingAllRef.current) return; // Doppelklick: der erste Durchlauf läuft noch
    if (!editedScanItems.length || !scanListId) {
      setScanItems(null);
      return;
    }

    addingAllRef.current = true;
    setIsAddingAll(true);
    let hasError = false;

    try {
      for (const item of editedScanItems) {
        try {
          const res = await fetch(`/api/shopping/${scanListId}/items`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ingredientName: item.name,
              amount: item.amount,
              unit: item.unit,
              isManual: true,
            }),
          });
          if (res.ok) {
            // Gesendete Zeilen fallen sofort raus: Ein zweiter Versuch nach einem
            // Teilfehler darf sie nicht noch einmal schicken (die Mengen würden addiert).
            setEditedScanItems((prev) => prev.filter((x) => x !== item));
          } else {
            hasError = true;
          }
        } catch {
          hasError = true;
        }
      }
    } finally {
      if (hasError) {
        setScanError(t("scan.addingError"));
        // Modal stays open with the failed rows so user can see the error
      } else {
        setScanItems(null); // only close on full success
      }
      addingAllRef.current = false;
      setIsAddingAll(false);
      fetchLists(); // always refresh
    }
  }

  function formatDateRange(start: string, end: string) {
    const s = new Date(start);
    const e = new Date(end);
    return `${s.toLocaleDateString(locale, { day: "numeric", month: "short" })} – ${e.toLocaleDateString(locale, { day: "numeric", month: "short" })}`;
  }

  const renderItem = (listId: string, item: ShoppingItem) => (
    <div
      key={item.id}
      className={`flex items-center gap-3 px-4 py-2.5 min-h-[44px] ${
        leaving.has(item.id) ? "opacity-40 motion-safe:transition-opacity motion-safe:duration-500" : ""
      }`}
    >
      <label className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
        <input
          type="checkbox"
          checked={item.checked}
          onChange={() => toggleCheck(listId, item.id, item.checked)}
          className="w-[18px] h-[18px] rounded accent-amber-500 flex-shrink-0 cursor-pointer"
        />
        <span className={`min-w-0 break-words text-sm leading-snug ${item.checked ? "line-through text-stone-400" : "text-stone-800"}`}>
          {(() => {
            const amount = Number(item.amount);
            if (amount <= 0) return null;
            // Bei "1 Stück <nicht zählbar>" Menge ganz weglassen (Salz, Pfeffer, Olivenöl)
            const uncountableCategories = ["Gewürze & Kräuter", "Öle & Essig"];
            const isUncountable = item.unit === "stueck" && amount === 1 &&
              uncountableCategories.includes(item.ingredient.category);
            if (isUncountable) return null;
            return (
              <span className="font-medium">
                {formatAmount(amount, locale)}{" "}
                {item.unit === "stueck" ? "" : unitLabel(item.unit, amount) + " "}
              </span>
            );
          })()}
          {item.ingredient.name}
        </span>
      </label>
      <button
        onClick={() => deleteItem(listId, item)}
        aria-label={tCommon("delete")}
        className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-300 hover:text-red-500 hover:bg-red-50 flex-shrink-0 transition-colors"
      >
        ✕
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Generation controls: full form when no list, quiet link row when list exists */}
      {lists.length === 0 || generating ? (
        <form onSubmit={generate} className="flex items-center gap-2">
          <span className="text-sm text-stone-600 whitespace-nowrap">{t("forNextDays")}</span>
          <input
            type="number"
            min={1}
            max={60}
            value={days}
            onChange={(e) => setDays(Math.max(1, Math.min(60, Number(e.target.value))))}
            className="w-16 border border-stone-200 rounded-lg px-2 py-2 text-sm text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
          <span className="text-sm text-stone-600 whitespace-nowrap">{t("days")}</span>
          <button
            type="submit"
            disabled={generating}
            aria-busy={generating}
            className="ml-auto bg-stone-900 text-white px-4 py-2 rounded-lg hover:bg-stone-800 disabled:opacity-50 font-medium text-sm whitespace-nowrap flex items-center gap-1.5"
          >
            {generating && (
              <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-20" />
                <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
            )}
            {generating ? tCommon("loading") : t("generate")}
          </button>
        </form>
      ) : (
        /* Condensed row when list exists */
        <div className="flex items-center gap-3">
          <button
            onClick={doGenerate}
            className="flex items-center gap-1.5 text-sm text-stone-400 hover:text-stone-600 transition-colors"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M23 4v6h-6" /><path d="M1 20v-6h6" /><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
            {t("generate")}
          </button>
          <span className="text-stone-200 select-none">·</span>
          <button
            data-testid="scan-button"
            onClick={() => { setScanListId(lists[0].id); fileInputRef.current?.click(); }}
            disabled={scanningListId !== null}
            className="flex items-center gap-1.5 text-sm text-stone-400 hover:text-stone-600 disabled:opacity-50 transition-colors"
          >
            {scanningListId !== null ? (
              <svg className="w-3.5 h-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-20" />
                <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
            ) : (
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            )}
            {scanningListId !== null ? t("scan.loadingButton") : t("scan.button")}
          </button>
        </div>
      )}

      {generateError && <p className="text-red-500 text-sm">{generateError}</p>}
      {error && <p className="text-red-500 text-sm">{error}</p>}
      {actionError && <p role="alert" className="text-red-500 text-sm">{actionError}</p>}

      {initialLoading ? (
        <Spinner label={tCommon("loading")} />
      ) : lists.length === 0 && !error ? (
        <div className="py-14 text-center space-y-2">
          <p className="text-sm font-medium text-stone-600">{t("noLists")}</p>
          <p className="text-sm text-stone-400">{t("noListsHint")}</p>
        </div>
      ) : null}

      {lists.map((list) => {
        const boughtItems = list.items.filter((i) => i.checked && !leaving.has(i.id));
        const grouped = list.items.reduce<Record<string, ShoppingItem[]>>((acc, item) => {
          if (item.checked && !leaving.has(item.id)) return acc;
          const cat = item.ingredient.category;
          (acc[cat] ??= []).push(item);
          return acc;
        }, {});

        const remaining = list.items.filter((i) => !i.checked).length;
        const total = list.items.length;
        const isRefreshing = refreshingId === list.id;
        const isConfirmingDelete = confirmDeleteListId === list.id;

        const done = total - remaining;
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;

        return (
          <div key={list.id} className="bg-white rounded-xl border overflow-hidden">
            {/* Card header */}
            <div className="px-4 pt-4 pb-3">
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold text-stone-900 truncate">{list.name}</h3>
                  <p className="text-xs text-stone-400 mt-0.5">
                    {formatDateRange(list.startDate, list.endDate)}
                  </p>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0 -mr-1">
                  {isConfirmingDelete ? (
                    // Inline confirm — replaces both action buttons
                    <div className="flex items-center gap-1">
                      <span className="text-xs text-stone-500 mr-0.5">{t("deleteListConfirm")}</span>
                      <button
                        onClick={() => { doDeleteList(list.id); setConfirmDeleteListId(null); }}
                        className="px-2.5 py-1.5 text-xs font-medium bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors"
                      >
                        {tCommon("yes")}
                      </button>
                      <button
                        onClick={() => setConfirmDeleteListId(null)}
                        className="px-2.5 py-1.5 text-xs font-medium text-stone-500 hover:text-stone-800 transition-colors"
                      >
                        {tCommon("no")}
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        onClick={() => refreshList(list.id)}
                        disabled={isRefreshing}
                        aria-label={t("refresh")}
                        title={t("refresh")}
                        className="w-9 h-9 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-50 disabled:opacity-40 transition-colors"
                      >
                        <svg className={`w-4 h-4 ${isRefreshing ? "animate-spin" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                          <path d="M23 4v6h-6" /><path d="M1 20v-6h6" /><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                        </svg>
                      </button>
                      <button
                        onClick={() => deleteList(list.id)}
                        aria-label={tCommon("delete")}
                        className="w-9 h-9 flex items-center justify-center rounded-lg text-stone-400 hover:text-red-500 hover:bg-red-50 transition-colors text-sm"
                      >
                        ✕
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Progress bar */}
              {total > 0 && (
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-1.5 bg-stone-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-400 rounded-full transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="text-xs text-stone-400 tabular-nums whitespace-nowrap">
                    {done}/{total}
                  </span>
                </div>
              )}
            </div>

            {/* Items grouped by category */}
            <div className="border-t border-stone-100">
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
                <div key={category}>
                  <p className="px-4 pt-3 pb-1 text-[11px] font-semibold text-stone-400 uppercase tracking-wider">
                    {categoryName(category)}
                  </p>
                  {catItems.map((item) => renderItem(list.id, item))}
                </div>
              ))}
            </div>

            {/* Bought items — out of the way, one tap brings them back into view */}
            {boughtItems.length > 0 && (
              <div className="border-t border-stone-100">
                <button
                  onClick={() => setShowBought((v) => !v)}
                  aria-controls={`bought-${list.id}`}
                  className="w-full flex items-center gap-2 px-4 py-3 text-sm text-stone-500 hover:text-stone-700 hover:bg-stone-50 transition-colors"
                >
                  <svg
                    className={`w-4 h-4 motion-safe:transition-transform ${showBought ? "rotate-90" : ""}`}
                    viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M8 5l5 5-5 5" />
                  </svg>
                  {showBought ? t("hideBought") : t("showBought")}
                  <span className="ml-auto tabular-nums">{boughtItems.length}</span>
                </button>
                <div id={`bought-${list.id}`} hidden={!showBought}>
                  {showBought && boughtItems.map((item) => renderItem(list.id, item))}
                </div>
              </div>
            )}

            {/* Deleted items — stay visible with strikethrough for cart verification */}
            {(pendingDeletes.filter((p) => p.listId === list.id).length > 0 ||
              removedItems.filter((p) => p.listId === list.id).length > 0) && (
              <div className="border-t border-stone-100">
                {pendingDeletes.filter((p) => p.listId === list.id).map((pending) => (
                  <div key={pending.itemId} className="flex items-center gap-3 px-4 py-2.5 min-h-[44px]">
                    <div className="w-[18px] h-[18px] flex-shrink-0" />
                    <span className="flex-1 text-sm line-through text-stone-300 min-w-0 break-words leading-snug">
                      {pending.item.ingredient.name}
                    </span>
                    <button
                      onClick={() => undoItemDelete(pending.itemId)}
                      className="text-xs text-stone-300 hover:text-amber-600 transition-colors flex-shrink-0"
                    >
                      {t("undo")}
                    </button>
                  </div>
                ))}
                {removedItems.filter((p) => p.listId === list.id).map((removed) => (
                  <div key={removed.itemId} className="flex items-center gap-3 px-4 py-2.5 min-h-[44px]">
                    <div className="w-[18px] h-[18px] flex-shrink-0" />
                    <span className="flex-1 text-sm line-through text-stone-300 min-w-0 break-words leading-snug">
                      {removed.item.ingredient.name}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Completion band — only when list is done and no pending removals */}
            {done === total && total > 0 && pendingDeletes.filter((p) => p.listId === list.id).length === 0 && (
              <div
                className="px-4 py-3 bg-amber-50 border-t border-amber-100 flex items-center gap-2"
                style={{ animation: "fadeIn 0.4s ease-out" }}
              >
                <svg className="w-4 h-4 text-amber-600 flex-shrink-0" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                </svg>
                <span className="text-sm font-medium text-amber-800">{t("allDone")}</span>
              </div>
            )}

            {/* Add item — collapsed by default, expands on tap */}
            <div className="border-t border-stone-100">
              {expandedAddFormId === list.id ? (
                <div className="px-4 py-3">
                  <AddItemForm
                    listId={list.id}
                    standards={standards}
                    onAdded={fetchLists}
                  />
                </div>
              ) : (
                <button
                  onClick={() => setExpandedAddFormId(list.id)}
                  className="w-full flex items-center gap-2 px-4 py-3 text-sm text-stone-400 hover:text-stone-600 hover:bg-stone-50 transition-colors"
                >
                  <svg className="w-4 h-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                    <path d="M10 4v12M4 10h12" />
                  </svg>
                  {t("addIngredient")}
                </button>
              )}
            </div>
          </div>
        );
      })}

      {/* Hidden file input for camera/file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleScan}
      />

      {/* Scan preview modal */}
      {scanItems !== null && (
        <div
          data-testid="scan-modal"
          className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[80vh] overflow-y-auto p-6 space-y-4">
            <h2 className="text-lg font-semibold text-stone-900">{t("scan.modalTitle")}</h2>

            {editedScanItems.length === 0 ? (
              <p className="text-stone-500 text-sm">{t("scan.noItems")}</p>
            ) : (
              <div className="space-y-2">
                {editedScanItems.map((item, i) => (
                  <div key={i} className="flex gap-2 items-center">
                    <input
                      value={item.name}
                      onChange={(e) => updateScanItem(i, "name", e.target.value)}
                      disabled={isAddingAll}
                      className="flex-1 border border-stone-200 rounded-lg px-2 py-1.5 text-sm"
                      placeholder={t("scan.itemName")}
                    />
                    <input
                      type="number"
                      value={item.amount}
                      onChange={(e) => updateScanItem(i, "amount", Number(e.target.value))}
                      disabled={isAddingAll}
                      className="w-16 border border-stone-200 rounded-lg px-2 py-1.5 text-sm"
                      placeholder={t("scan.itemAmount")}
                      min="0"
                      step="any"
                    />
                    <select
                      value={item.unit}
                      onChange={(e) => updateScanItem(i, "unit", e.target.value)}
                      disabled={isAddingAll}
                      className="border border-stone-200 rounded-lg px-2 py-1.5 text-sm"
                      aria-label={t("scan.itemUnit")}
                    >
                      {UNITS.map((u) => (
                        <option key={u} value={u}>
                          {isUnit(u) ? tUnits(u) : u}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => removeScanItem(i)}
                      disabled={isAddingAll}
                      aria-label={t("scan.removeItem")}
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-400 hover:text-red-500 hover:bg-red-50 transition-colors flex-shrink-0"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}

            {scanError && <p className="text-red-500 text-sm">{scanError}</p>}

            <div className="flex gap-2 justify-end pt-2">
              <button
                onClick={() => { setScanItems(null); setScanError(null); }}
                disabled={isAddingAll}
                className="px-4 py-2 text-sm text-stone-600 hover:text-stone-900 transition-colors"
              >
                {tCommon("cancel")}
              </button>
              {editedScanItems.length > 0 && (
                <button
                  data-testid="scan-add-all-button"
                  onClick={handleAddAll}
                  disabled={isAddingAll}
                  className="px-4 py-2 text-sm bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50 transition-colors font-medium"
                >
                  {isAddingAll ? t("scan.addingAll") : t("scan.addAll")}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
