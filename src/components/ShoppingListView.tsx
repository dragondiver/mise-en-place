"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Spinner } from "./Spinner";

function fmtIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function DateRangePicker({
  startDate,
  endDate,
  onChange,
}: {
  startDate: string;
  endDate: string;
  onChange: (start: string, end: string) => void;
}) {
  const t = useTranslations("shopping");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [viewDate, setViewDate] = useState(() => new Date());
  const [picking, setPicking] = useState<"start" | "end">("start");
  const [hovered, setHovered] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const today = useMemo(() => fmtIso(new Date()), []);

  const dowLabels = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const d = new Date(2024, 0, 1 + i); // 1 Jan 2024 = Monday
        return d.toLocaleDateString(locale, { weekday: "short" }).replace(".", "").slice(0, 2);
      }),
    [locale]
  );

  function getDays(year: number, month: number): (Date | null)[] {
    const first = new Date(year, month, 1);
    const last = new Date(year, month + 1, 0);
    const startDow = first.getDay() === 0 ? 6 : first.getDay() - 1;
    const days: (Date | null)[] = Array(startDow).fill(null);
    for (let d = 1; d <= last.getDate(); d++) days.push(new Date(year, month, d));
    return days;
  }

  function selectQuick(offset: number) {
    const now = new Date();
    const dow = now.getDay();
    const mondayDiff = dow === 0 ? -6 : 1 - dow;
    const monday = new Date(now);
    monday.setDate(now.getDate() + mondayDiff + offset * 7);
    monday.setHours(0, 0, 0, 0);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    // For current week, start from today (not Monday) if today > Monday
    const start = offset === 0 ? (fmtIso(now) > fmtIso(monday) ? fmtIso(now) : fmtIso(monday)) : fmtIso(monday);
    onChange(start, fmtIso(sunday));
    setOpen(false);
    setPicking("start");
  }

  function handleDay(day: Date) {
    const s = fmtIso(day);
    if (s < today) return; // reject past dates
    if (picking === "start" || !startDate) {
      onChange(s, "");
      setPicking("end");
    } else {
      const [a, b] = s < startDate ? [s, startDate] : [startDate, s];
      onChange(a, b);
      setOpen(false);
      setPicking("start");
      setHovered(null);
    }
  }

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setPicking("start");
      }
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const days = getDays(year, month);
  const monthLabel = viewDate.toLocaleDateString(locale, { month: "long", year: "numeric" });

  const triggerLabel =
    startDate && endDate
      ? `${new Date(startDate + "T00:00").toLocaleDateString(locale, { day: "numeric", month: "short" })} – ${new Date(endDate + "T00:00").toLocaleDateString(locale, { day: "numeric", month: "short" })}`
      : startDate
      ? `${new Date(startDate + "T00:00").toLocaleDateString(locale, { day: "numeric", month: "short" })} – …`
      : t("selectRange");

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => { setOpen((v) => !v); if (!open) setPicking("start"); }}
        className="flex items-center gap-2 w-full border border-stone-200 rounded-lg px-3 py-2 text-sm text-left hover:border-stone-300 transition-colors"
      >
        <svg className="w-4 h-4 text-stone-400 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
        </svg>
        <span className={`flex-1 ${startDate ? "text-stone-900" : "text-stone-400"}`}>{triggerLabel}</span>
        <svg className="w-3.5 h-3.5 text-stone-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>

      {open && (
        <div className="absolute z-20 left-0 right-0 top-full mt-1 bg-white border border-stone-200 rounded-xl shadow-lg p-3">
          {/* Quick buttons */}
          <div className="flex gap-2 mb-3">
            {[{ label: t("thisWeek"), offset: 0 }, { label: t("nextWeek"), offset: 1 }].map(({ label, offset }) => (
              <button
                key={offset}
                type="button"
                onClick={() => selectQuick(offset)}
                className="flex-1 py-1.5 text-xs font-medium border border-stone-200 rounded-lg hover:bg-stone-50 text-stone-700 transition-colors"
              >
                {label}
              </button>
            ))}
          </div>

          {/* Month nav */}
          <div className="flex items-center justify-between mb-1.5">
            <button type="button" onClick={() => setViewDate(new Date(year, month - 1, 1))}
              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-stone-100 text-stone-500 transition-colors">
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
            </button>
            <p className="text-xs font-semibold text-stone-900 capitalize">{monthLabel}</p>
            <button type="button" onClick={() => setViewDate(new Date(year, month + 1, 1))}
              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-stone-100 text-stone-500 transition-colors">
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M9 18l6-6-6-6" /></svg>
            </button>
          </div>

          {/* DOW headers */}
          <div className="grid grid-cols-7 mb-0.5">
            {dowLabels.map((d) => (
              <div key={d} className="text-center text-[10px] font-medium text-stone-400 py-0.5">{d}</div>
            ))}
          </div>

          {/* Days */}
          <div className="grid grid-cols-7">
            {days.map((day, i) => {
              if (!day) return <div key={`e-${i}`} className="h-8" />;
              const s = fmtIso(day);
              const isPast = s < today;
              const isStart = s === startDate;
              const isEnd = s === endDate && !!endDate;
              const effectiveEnd = picking === "end" && hovered ? hovered : endDate;
              const inRange = startDate && effectiveEnd && !isStart && !isEnd
                ? s > (startDate < effectiveEnd ? startDate : effectiveEnd) &&
                  s < (startDate < effectiveEnd ? effectiveEnd : startDate)
                : false;
              const isToday = s === today;

              return (
                <button
                  key={s}
                  type="button"
                  disabled={isPast}
                  onClick={() => handleDay(day)}
                  onMouseEnter={() => !isPast && picking === "end" && setHovered(s)}
                  onMouseLeave={() => setHovered(null)}
                  className={[
                    "h-8 w-full flex items-center justify-center text-xs transition-colors rounded-lg",
                    isPast
                      ? "text-stone-300 cursor-not-allowed"
                      : isStart || isEnd
                      ? "bg-amber-500 text-white font-semibold"
                      : inRange
                      ? "bg-amber-100 text-amber-900"
                      : isToday
                      ? "font-semibold text-amber-700 hover:bg-stone-100"
                      : "text-stone-700 hover:bg-stone-100",
                  ].join(" ")}
                >
                  {day.getDate()}
                </button>
              );
            })}
          </div>

          {picking === "end" && startDate && (
            <p className="text-[11px] text-stone-400 text-center mt-2">{t("selectEndDate")}</p>
          )}
        </div>
      )}
    </div>
  );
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
    <form onSubmit={handleSubmit} className="pt-3 space-y-2">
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

type ScanItem = { name: string; amount: number; unit: string };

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

  // Scan state
  const [scanningListId, setScanningListId] = useState<string | null>(null);
  const [scanItems, setScanItems] = useState<ScanItem[] | null>(null);
  const [editedScanItems, setEditedScanItems] = useState<ScanItem[]>([]);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isAddingAll, setIsAddingAll] = useState(false);
  const [scanListId, setScanListId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync scanItems → editedScanItems when modal opens
  useEffect(() => {
    if (scanItems !== null) {
      setEditedScanItems(scanItems.map((item) => ({ ...item })));
    }
  }, [scanItems]);

  function updateScanItem(index: number, field: keyof ScanItem, value: string | number) {
    setEditedScanItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
    );
  }

  function removeScanItem(index: number) {
    setEditedScanItems((prev) => prev.filter((_, i) => i !== index));
  }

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
        setScanError(t("scan.errorTitle"));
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
    if (!editedScanItems.length || !scanListId) {
      setScanItems(null);
      return;
    }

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
          if (!res.ok) hasError = true;
        } catch {
          hasError = true;
        }
      }
    } finally {
      if (hasError) {
        setScanError(t("scan.addingError"));
        // Modal stays open so user can see the error
      } else {
        setScanItems(null); // only close on full success
      }
      setIsAddingAll(false);
      fetchLists(); // always refresh
    }
  }

  function formatDateRange(start: string, end: string) {
    const s = new Date(start);
    const e = new Date(end);
    return `${s.toLocaleDateString(locale, { day: "numeric", month: "short" })} – ${e.toLocaleDateString(locale, { day: "numeric", month: "short" })}`;
  }

  return (
    <div className="space-y-6">
      <form onSubmit={generate} className="space-y-2">
        <DateRangePicker
          startDate={startDate}
          endDate={endDate}
          onChange={(s, e) => { setStartDate(s); setEndDate(e); }}
        />
        <button
          type="submit"
          disabled={generating || !startDate || !endDate}
          aria-busy={generating}
          aria-label={generating ? tCommon("loading") : t("generate")}
          className="w-full bg-stone-900 text-white px-4 py-2 rounded-lg hover:bg-stone-800 disabled:opacity-50 font-medium text-sm"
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
                  <button
                    data-testid="scan-button"
                    onClick={() => { setScanListId(list.id); fileInputRef.current?.click(); }}
                    disabled={scanningListId === list.id}
                    aria-label={scanningListId === list.id ? t("scan.loadingButton") : t("scan.button")}
                    title={scanningListId === list.id ? t("scan.loadingButton") : t("scan.button")}
                    className="w-9 h-9 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-50 disabled:opacity-40 transition-colors"
                  >
                    {scanningListId === list.id ? (
                      <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
                        <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-20" />
                        <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                      </svg>
                    ) : (
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                        <circle cx="12" cy="13" r="4" />
                      </svg>
                    )}
                  </button>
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

            {/* Add item form */}
            <div className="px-4 pb-3 border-t border-stone-100">
              <AddItemForm listId={list.id} standards={standards} onAdded={fetchLists} />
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
                    {category}
                  </p>
                  {[...catItems].sort((a, b) => Number(a.checked) - Number(b.checked)).map((item) => (
                    <div key={item.id} className="flex items-center gap-3 px-4 py-2.5 min-h-[44px]">
                      <label className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.checked}
                          onChange={() => toggleCheck(list.id, item.id, item.checked)}
                          className="w-[18px] h-[18px] rounded accent-amber-500 flex-shrink-0 cursor-pointer"
                        />
                        <span className={`min-w-0 break-words text-sm leading-snug ${item.checked ? "line-through text-stone-400" : "text-stone-800"}`}>
                          <span className="font-medium">
                            {Number(item.amount) % 1 === 0
                              ? Number(item.amount)
                              : Number(item.amount).toFixed(1)}{" "}
                            {isUnitKey(item.unit) ? tUnits(item.unit) : item.unit}
                          </span>
                          {" "}{item.ingredient.name}
                        </span>
                      </label>
                      <button
                        onClick={() => deleteItem(list.id, item.id)}
                        aria-label={t("scan.removeItem")}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-300 hover:text-red-500 hover:bg-red-50 flex-shrink-0 transition-colors"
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
                      className="flex-1 border border-stone-200 rounded-lg px-2 py-1.5 text-sm"
                      placeholder={t("scan.itemName")}
                    />
                    <input
                      type="number"
                      value={item.amount}
                      onChange={(e) => updateScanItem(i, "amount", Number(e.target.value))}
                      className="w-16 border border-stone-200 rounded-lg px-2 py-1.5 text-sm"
                      placeholder={t("scan.itemAmount")}
                      min="0"
                      step="any"
                    />
                    <select
                      value={item.unit}
                      onChange={(e) => updateScanItem(i, "unit", e.target.value)}
                      className="border border-stone-200 rounded-lg px-2 py-1.5 text-sm"
                      aria-label={t("scan.itemUnit")}
                    >
                      {UNITS.map((u) => (
                        <option key={u} value={u}>
                          {isUnitKey(u) ? tUnits(u) : u}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => removeScanItem(i)}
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
