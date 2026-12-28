"use client";

import { useTranslations } from "next-intl";

export function TagFilter({
  tags,
  selected,
  onSelect,
}: {
  tags: string[];
  selected: string | null;
  onSelect: (tag: string | null) => void;
}) {
  const t = useTranslations("dashboard");

  return (
    <div
      role="group"
      aria-label={t("filterByTag")}
      className="flex gap-1.5 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
    >
      {tags.map((tag) => (
        <button
          key={tag}
          onClick={() => onSelect(selected === tag ? null : tag)}
          className={`flex-shrink-0 px-3 py-1.5 text-xs font-medium rounded-full transition-colors touch-manipulation ${
            selected === tag
              ? "bg-indigo-600 text-white"
              : "bg-stone-100 text-stone-700 hover:bg-stone-200"
          }`}
        >
          {tag}
        </button>
      ))}
    </div>
  );
}
