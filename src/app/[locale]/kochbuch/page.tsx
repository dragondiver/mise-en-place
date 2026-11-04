"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { filterIndexEntries, groupIngredientIndex, matchesIndexSearch } from "@/lib/kochbuch-gruppen";
import type { IngredientIndexEntry, KochbuchRecipe, Tri } from "@/lib/kochbuch";

type FilterKey = "proteinRich" | "fiberRich" | "quick" | "notCookedRecently";
const FILTERS: FilterKey[] = ["proteinRich", "fiberRich", "quick", "notCookedRecently"];

type Data = {
  recipes: KochbuchRecipe[];
  index: IngredientIndexEntry[];
  unassigned: { id: string; title: string }[];
};

export default function KochbuchPage() {
  const t = useTranslations("cookbook");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(false);
  const [active, setActive] = useState<Set<FilterKey>>(new Set());
  const [query, setQuery] = useState("");

  useEffect(() => {
    fetch("/api/kochbuch")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setData)
      .catch(() => setError(true));
  }, []);

  // Filter wirken zusammen (UND). Nur "ja" zählt; "unbekannt" fällt heraus,
  // wird aber an jedem Filter als Zahl ausgewiesen.
  const matching = useMemo(() => {
    if (!data) return new Map<string, KochbuchRecipe>();
    return new Map(
      data.recipes
        .filter((r) => [...active].every((k) => r[k] === true))
        .map((r) => [r.id, r])
    );
  }, [data, active]);

  const unknownCount = (key: FilterKey) =>
    data ? data.recipes.filter((r) => (r[key] as Tri) === null).length : 0;

  const index = useMemo(() => {
    if (!data) return [];
    const filtered = data.index
      .map((e) => ({ ...e, recipes: e.recipes.filter((r) => matching.has(r.id)) }))
      .filter((e) => e.recipes.length > 0);
    return filterIndexEntries(filtered, query);
  }, [data, matching, query]);

  const groups = useMemo(() => groupIngredientIndex(index), [index]);

  const unassigned = useMemo(
    () =>
      data
        ? data.unassigned.filter((r) => matching.has(r.id) && matchesIndexSearch(r.title, query))
        : [],
    [data, matching, query]
  );

  // Die Zahl folgt dem, was sichtbar ist: Filter und Suchfeld zusammen.
  const visibleCount = useMemo(
    () => new Set([...index.flatMap((e) => e.recipes.map((r) => r.id)), ...unassigned.map((r) => r.id)]).size,
    [index, unassigned]
  );

  const toggle = (key: FilterKey) =>
    setActive((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-5">
      <h1 className="text-2xl font-semibold text-stone-900" style={{ fontFamily: "var(--font-display)" }}>
        {t("title")}
      </h1>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("searchPlaceholder")}
        aria-label={t("searchPlaceholder")}
        data-testid="kochbuch-search"
        className="w-full px-3 py-2 rounded-lg border border-stone-200 bg-white text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-stone-400"
      />

      <div className="flex flex-wrap gap-2" role="group" aria-label={t("filters")}>
        {FILTERS.map((key) => {
          const on = active.has(key);
          const unknown = key === "notCookedRecently" ? 0 : unknownCount(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              data-testid={`filter-${key}`}
              onClick={() => toggle(key)}
              className={`px-3 py-1.5 rounded-full border text-sm transition-colors ${
                on
                  ? "bg-stone-900 border-stone-900 text-white"
                  : "bg-white border-stone-200 text-stone-700 hover:border-stone-300"
              }`}
            >
              {t(`filter.${key}`)}
              {unknown > 0 && (
                <span className={on ? "text-stone-300" : "text-stone-400"}>
                  {" "}
                  · {t("unknown", { count: unknown })}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {error && <p className="text-sm text-red-700">{t("loadError")}</p>}
      {!data && !error && <p className="text-sm text-stone-500">{t("loading")}</p>}

      {data && (
        <>
          <p className="text-sm text-stone-500" data-testid="kochbuch-count">
            {t("recipeCount", { count: visibleCount })}
          </p>
          {groups.length === 0 && unassigned.length === 0 ? (
            <p className="text-stone-600">{t("empty")}</p>
          ) : (
            <div className="space-y-6">
              {groups.map((g) => (
                <section key={g.letter} aria-labelledby={`letter-${g.letter}`}>
                  <h2 id={`letter-${g.letter}`} className="text-lg font-semibold text-stone-900 border-b border-stone-200 pb-1 mb-2">
                    {g.letter}
                  </h2>
                  <ul className="space-y-3">
                    {g.entries.map((e) => (
                      <li key={e.name}>
                        <div className="font-medium text-stone-800">{e.name}</div>
                        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                          {e.recipes.map((r) => (
                            <li key={r.id}>
                              <Link href={`/recipes/${r.id}`} className="text-stone-600 underline decoration-stone-300 hover:text-stone-900">
                                {r.title}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {unassigned.length > 0 && (
                <section aria-labelledby="unassigned" data-testid="kochbuch-unassigned">
                  <h2 id="unassigned" className="text-lg font-semibold text-stone-900 border-b border-stone-200 pb-1 mb-2">
                    {t("unassigned")}
                  </h2>
                  <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                    {unassigned.map((r) => (
                      <li key={r.id}>
                        <Link href={`/recipes/${r.id}`} className="text-stone-600 underline decoration-stone-300 hover:text-stone-900">
                          {r.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
