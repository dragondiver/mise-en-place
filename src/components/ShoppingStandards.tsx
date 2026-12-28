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
  // By name, not by position: a save that finishes late re-sorts the list.
  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const editRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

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

  function cancelEdit() {
    setEditing(null);
    setError("");
  }

  function handleRemove(item: string) {
    save(standards.filter((s) => s !== item));
  }

  function startEdit(item: string) {
    setEditing(item);
    setEditValue(item);
    setTimeout(() => editRef.current?.select(), 0);
  }

  async function commitEdit() {
    const original = editing;
    if (original === null || inFlight.current) return;
    const trimmed = editValue.trim();
    if (!trimmed || (trimmed !== original && standards.includes(trimmed))) {
      setEditing(null);
      return;
    }
    if (trimmed !== original) {
      const updated = standards.map((s) => (s === original ? trimmed : s))
        .sort((a, b) => a.localeCompare(b));
      inFlight.current = true;
      const ok = await save(updated);
      inFlight.current = false;
      // On failure the field stays open with the typed text.
      if (!ok) return;
    }
    // Another field may have been opened while this one was saving.
    setEditing((current) => (current === original ? null : current));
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
          {standards.map((s) => (
            <span
              key={s}
              className="inline-flex items-center gap-1 px-2 py-0.5 bg-stone-100 text-stone-700 text-sm rounded-full"
            >
              {editing === s ? (
                <input
                  ref={editRef}
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  onBlur={(e) => {
                    // Tabbing to "cancel" must not save first.
                    if (cancelRef.current && e.relatedTarget === cancelRef.current) return;
                    commitEdit();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); commitEdit(); }
                    if (e.key === "Escape") cancelEdit();
                  }}
                  className="bg-white border rounded px-1 py-0 text-sm w-24"
                  autoFocus
                />
              ) : (
                <button
                  type="button"
                  onClick={() => startEdit(s)}
                  className="hover:text-stone-900 cursor-text"
                >
                  {s}
                </button>
              )}
              {editing === s ? (
                <button
                  ref={cancelRef}
                  type="button"
                  // Keeps the focus in the field: leaving it would save.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={cancelEdit}
                  className="min-h-11 px-1 text-xs font-medium text-stone-600 hover:text-stone-900"
                >
                  {tCommon("cancel")}
                </button>
              ) : (
                <button
                  onClick={() => handleRemove(s)}
                  className="text-stone-400 hover:text-red-500"
                  aria-label={tCommon("removeNamed", { name: s })}
                >
                  ✕
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
