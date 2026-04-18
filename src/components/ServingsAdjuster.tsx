"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

export function ServingsAdjuster({
  baseServings,
  onChange,
}: {
  baseServings: number;
  onChange: (multiplier: number) => void;
}) {
  const t = useTranslations("recipe");
  const [servings, setServings] = useState(baseServings);

  function update(val: number) {
    const clamped = Math.max(1, val);
    setServings(clamped);
    onChange(clamped / baseServings);
  }

  return (
    <div className="flex items-center gap-3">
      <span className="text-sm font-medium">{t("servings")}:</span>
      <button
        type="button"
        onClick={() => update(servings - 1)}
        className="w-8 h-8 rounded-full border flex items-center justify-center hover:bg-gray-100"
      >
        −
      </button>
      <span className="text-lg font-semibold w-8 text-center">{servings}</span>
      <button
        type="button"
        onClick={() => update(servings + 1)}
        className="w-8 h-8 rounded-full border flex items-center justify-center hover:bg-gray-100"
      >
        +
      </button>
    </div>
  );
}
