"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

const FAQ_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8"] as const;

export default function FaqPage() {
  const t = useTranslations("faq");
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div className="max-w-lg space-y-4">
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      <div className="space-y-2">
        {FAQ_KEYS.map((key) => {
          const isOpen = openId === key;
          return (
            <div key={key} className="bg-white rounded-xl border overflow-hidden">
              <button
                type="button"
                onClick={() => setOpenId(isOpen ? null : key)}
                className="w-full flex items-center justify-between px-5 py-4 text-left"
              >
                <span className="font-medium text-sm">{t(`q${key}`)}</span>
                <svg
                  className={`w-4 h-4 text-stone-400 flex-shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                >
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
              {isOpen && (
                <div className="px-5 pb-4 text-sm text-stone-600 leading-relaxed">
                  {t(`a${key}`)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
