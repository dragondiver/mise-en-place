"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

type Mapping = {
  id: string;
  rawName: string;
  shoppingName: string;
  handling: string;
  part: string | null;
  source: string;
};

// Welcher Einkaufsname zu welchem Rohnamen aus den Rezepten gehört (#370).
// Hier korrigiert die Familie, wenn das Modell zwei verschiedene Waren
// zusammengelegt hat; eine Korrektur gilt ab dann für immer.
export function IngredientMappings() {
  const t = useTranslations("settings");
  const [rows, setRows] = useState<Mapping[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/family/ingredient-mappings")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data: Mapping[]) => setRows(data))
      .catch(() => setFailed(true));
  }, []);

  function startEdit(row: Mapping) {
    setEditingId(row.id);
    setEditValue(row.shoppingName);
    setTimeout(() => editRef.current?.select(), 0);
  }

  async function commitEdit(row: Mapping) {
    const trimmed = editValue.trim();
    setEditingId(null);
    if (!trimmed || trimmed === row.shoppingName) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/family/ingredient-mappings/${row.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shoppingName: trimmed }),
      });
      if (res.ok) {
        const updated: Mapping = await res.json();
        setRows((prev) => prev?.map((r) => (r.id === row.id ? updated : r)) ?? prev);
      } else {
        setError(t("mappingsSaveFailed"));
      }
    } catch {
      setError(t("mappingsSaveFailed"));
    }
    setSaving(false);
  }

  async function reset(row: Mapping) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/family/ingredient-mappings/${row.id}`, { method: "DELETE" });
      if (res.ok) setRows((prev) => prev?.filter((r) => r.id !== row.id) ?? prev);
      else setError(t("mappingsResetFailed"));
    } catch {
      setError(t("mappingsResetFailed"));
    }
    setSaving(false);
  }

  if (failed) return <p role="alert" className="text-sm text-red-600">{t("mappingsLoadFailed")}</p>;
  if (rows === null) return null;
  if (rows.length === 0) return <p className="text-sm text-stone-400">{t("mappingsEmpty")}</p>;

  const needle = filter.trim().toLocaleLowerCase("de");
  const shown = needle
    ? rows.filter((r) => r.rawName.toLocaleLowerCase("de").includes(needle) || r.shoppingName.toLocaleLowerCase("de").includes(needle))
    : rows;

  return (
    <div className="space-y-3">
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={t("mappingsFilter")}
        aria-label={t("mappingsFilter")}
        className="w-full border rounded-lg px-3 py-2 text-sm"
      />
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <ul className="divide-y divide-stone-100 max-h-96 overflow-y-auto">
        {shown.map((row) => (
          <li key={row.id} className="py-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
            <span className="text-stone-500 min-w-0 break-words">{row.rawName}</span>
            <span aria-hidden className="text-stone-300">→</span>
            {editingId === row.id ? (
              <input
                ref={editRef}
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onBlur={() => commitEdit(row)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); commitEdit(row); }
                  if (e.key === "Escape") setEditingId(null);
                }}
                aria-label={t("mappingsEdit", { name: row.rawName })}
                className="border rounded px-1 py-0 text-sm w-40"
                autoFocus
              />
            ) : (
              <button
                type="button"
                onClick={() => startEdit(row)}
                disabled={saving}
                title={t("mappingsEdit", { name: row.rawName })}
                className="font-medium text-stone-900 hover:underline cursor-text text-left"
              >
                {row.shoppingName}
              </button>
            )}
            {row.handling === "skip" && (
              <span className="text-xs text-stone-400">{t("mappingsSkip")}</span>
            )}
            {row.handling === "noAmount" && (
              <span className="text-xs text-stone-400">{t("mappingsNoAmount")}</span>
            )}
            {row.source === "manual" && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 bg-amber-100 text-amber-700 rounded-full">{t("mappingsManual")}</span>
            )}
            <button
              type="button"
              onClick={() => reset(row)}
              disabled={saving}
              className="ml-auto text-xs text-stone-300 hover:text-red-500 transition-colors"
              title={t("mappingsResetHint")}
            >
              {t("mappingsReset")}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
