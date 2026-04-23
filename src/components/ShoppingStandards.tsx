"use client";

import { useState, useCallback } from "react";
import { useTranslations } from "next-intl";

type Props = {
  initialStandards: string[] | null;
};

export function ShoppingStandards({ initialStandards }: Props) {
  const tCommon = useTranslations("common");
  const [standards, setStandards] = useState<string[]>(initialStandards ?? []);
  const [input, setInput] = useState("");
  const [saving, setSaving] = useState(false);

  const save = useCallback(async (updated: string[]) => {
    setSaving(true);
    const res = await fetch("/api/family", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shoppingStandards: updated }),
    });
    setSaving(false);
    if (res.ok) {
      setStandards(updated);
    }
  }, []);

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || standards.includes(trimmed)) return;
    const updated = [...standards, trimmed].sort((a, b) => a.localeCompare(b));
    setInput("");
    save(updated);
  }

  function handleRemove(item: string) {
    save(standards.filter((s) => s !== item));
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
          className="bg-indigo-600 text-white px-3 py-2 rounded-lg text-sm hover:bg-indigo-700 disabled:opacity-50"
        >
          +
        </button>
      </form>
      {standards.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {standards.map((s) => (
            <span
              key={s}
              className="inline-flex items-center gap-1 px-2 py-0.5 bg-stone-100 text-stone-700 text-sm rounded-full"
            >
              {s}
              <button
                onClick={() => handleRemove(s)}
                className="text-stone-400 hover:text-red-500"
                aria-label={`${s} entfernen`}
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
