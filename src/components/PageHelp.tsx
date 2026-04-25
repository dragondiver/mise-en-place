"use client";

import { useState, useRef, useEffect } from "react";
import { useTranslations } from "next-intl";

type Props = {
  pageKey: "recipes" | "calendar" | "shopping" | "suggestions" | "settings" | "scan";
};

export function PageHelp({ pageKey }: Props) {
  const t = useTranslations("help");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  return (
    <div ref={ref} className="relative flex-shrink-0">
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
        <div className="absolute left-0 top-full mt-2 z-50 w-72 sm:w-80 bg-indigo-50 border border-indigo-200 rounded-xl p-4 text-sm text-indigo-900 whitespace-pre-line leading-relaxed shadow-lg">
          {t(pageKey)}
        </div>
      )}
    </div>
  );
}
