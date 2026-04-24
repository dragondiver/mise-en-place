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
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`inline-flex items-center justify-center w-8 h-8 rounded-full border-2 text-sm font-bold transition-colors ${
          open
            ? "bg-indigo-600 border-indigo-600 text-white"
            : "bg-indigo-50 border-indigo-300 text-indigo-600 hover:bg-indigo-100"
        }`}
        aria-label={t("button")}
      >
        ?
      </button>
      {open && (
        <div className="mt-3 bg-indigo-50 border border-indigo-200 rounded-xl p-4 text-sm text-stone-700 whitespace-pre-line leading-relaxed">
          {t(pageKey)}
        </div>
      )}
    </div>
  );
}
