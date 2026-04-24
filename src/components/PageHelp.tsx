"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

type Props = {
  pageKey: "recipes" | "calendar" | "shopping" | "suggestions" | "settings" | "scan";
};

export function PageHelp({ pageKey }: Props) {
  const t = useTranslations("help");
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`w-7 h-7 rounded-full border text-xs font-bold transition-colors ${
          open
            ? "bg-indigo-100 border-indigo-300 text-indigo-700"
            : "bg-white border-stone-200 text-stone-400 hover:text-stone-600 hover:border-stone-300"
        }`}
        aria-label={t("button")}
      >
        ?
      </button>
      {open && (
        <div className="mt-2 bg-indigo-50 border border-indigo-200 rounded-xl p-4 text-sm text-stone-700 whitespace-pre-line leading-relaxed">
          {t(pageKey)}
        </div>
      )}
    </div>
  );
}
