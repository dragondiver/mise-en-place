"use client";

import { useState, useCallback, useRef } from "react";
import { useTranslations } from "next-intl";
import { translateApiError } from "@/lib/api-errors";
import { request } from "@/lib/client-request";

type Props = {
  initialStandards: string[] | null;
};

export function ShoppingStandards({ initialStandards }: Props) {
  const tCommon = useTranslations("common");
  const tErr = useTranslations("apiErrors");
  const [standards, setStandards] = useState<string[]>(initialStandards ?? []);
  const [input, setInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");
  const editRef = useRef<HTMLInputElement>(null);

  const save = useCallback(async (updated: string[]) => {
    setSaving(true);
    setError("");
    const res = await request("/api/family", "PUT", { shoppingStandards: updated });
    setSaving(false);
    if (res.ok) {
      setStandards(updated);
    } else {
      setError(translateApiError(tErr, res.code, tCommon("saveFailed")));
    }
    return res.ok;
  }, [tCommon, tErr]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || standards.includes(trimmed)) return;
    const updated = [...standards, trimmed].sort((a, b) => a.localeCompare(b));
    // Cleared only once saved, so a failed save keeps what was typed.
    if (await save(updated)) setInput((current) => (current.trim() === trimmed ? "" : current));
  }

  function handleRemove(item: string) {
    save(standards.filter((s) => s !== item));
  }

  function startEdit(index: number) {
    setEditingIndex(index);
    setEditValue(standards[index]);
    setTimeout(() => editRef.current?.select(), 0);
  }

  async function commitEdit() {
    if (editingIndex === null || inFlight.current) return;
    const trimmed = editValue.trim();
    if (!trimmed || (trimmed !== standards[editingIndex] && standards.includes(trimmed))) {
      setEditingIndex(null);
      return;
    }
    if (trimmed !== standards[editingIndex]) {
      const updated = standards.map((s, i) => (i === editingIndex ? trimmed : s))
        .sort((a, b) => a.localeCompare(b));
      inFlight.current = true;
      const ok = await save(updated);
      inFlight.current = false;
      // On failure the field stays open with the typed text.
      if (!ok) return;
    }
    setEditingIndex(null);
  }

  return (
    <div className="space-y-3">
      <form onSubmit={handleAdd} className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={tCommon("add")}
          className="flex-1 border rounded-lg px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={saving || !input.trim()}
          className="bg-stone-900 text-white px-3 py-2 rounded-lg text-sm hover:bg-stone-800 disabled:opacity-50 font-medium"
        >
          +
        </button>
      </form>
      {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
      {standards.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {standards.map((s, i) => (
            <span
              key={s}
              className="inline-flex items-center gap-1 px-2 py-0.5 bg-stone-100 text-stone-700 text-sm rounded-full"
            >
              {editingIndex === i ? (
                <input
                  ref={editRef}
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  onBlur={commitEdit}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); commitEdit(); }
                    if (e.key === "Escape") setEditingIndex(null);
                  }}
                  className="bg-white border rounded px-1 py-0 text-sm w-24"
                  autoFocus
                />
              ) : (
                <button
                  type="button"
                  onClick={() => startEdit(i)}
                  className="hover:text-stone-900 cursor-text"
                >
                  {s}
                </button>
              )}
              <button
                onClick={() => handleRemove(s)}
                className="text-stone-400 hover:text-red-500"
                aria-label={tCommon("removeNamed", { name: s })}
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
