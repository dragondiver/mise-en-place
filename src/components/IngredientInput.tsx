"use client";

import { useTranslations } from "next-intl";
import { UNITS } from "@/lib/units";
import { DEFAULT_CATEGORY } from "@/lib/categories";

export type IngredientRow = {
  clientId: string;
  name: string;
  amount: number;
  unit: string;
  category: string;
};


export function IngredientInput({
  ingredients,
  onChange,
}: {
  ingredients: IngredientRow[];
  onChange: (ingredients: IngredientRow[]) => void;
}) {
  const t = useTranslations("recipe");
  const tUnits = useTranslations("units");

  function updateRow(index: number, field: keyof IngredientRow, value: string | number) {
    const updated = [...ingredients];
    updated[index] = { ...updated[index], [field]: value };
    onChange(updated);
  }

  function addRow() {
    onChange([...ingredients, { clientId: crypto.randomUUID(), name: "", amount: 0, unit: "g", category: DEFAULT_CATEGORY }]);
  }

  function removeRow(index: number) {
    onChange(ingredients.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-2">
      {ingredients.map((ing, i) => (
        <div key={ing.clientId} className="flex gap-2 items-center">
          <input
            value={ing.name}
            onChange={(e) => updateRow(i, "name", e.target.value)}
            placeholder={t("ingredientName")}
            className="min-w-0 flex-1 border rounded px-3 py-1.5 text-sm"
          />
          <input
            type="number"
            value={ing.amount || ""}
            onChange={(e) => updateRow(i, "amount", Number(e.target.value))}
            placeholder={t("ingredientAmount")}
            min={0}
            step="any"
            className="w-16 border rounded px-2 py-1.5 text-sm"
          />
          <select
            value={ing.unit}
            onChange={(e) => updateRow(i, "unit", e.target.value)}
            className="w-20 border rounded px-2 py-1.5 text-sm"
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {tUnits(u)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => removeRow(i)}
            className="text-red-400 hover:text-red-600 px-1 text-sm"
            aria-label={t("removeIngredient")}
          >
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={addRow}
        className="text-sm text-stone-500 hover:text-stone-700"
      >
        + {t("addIngredient")}
      </button>
    </div>
  );
}
