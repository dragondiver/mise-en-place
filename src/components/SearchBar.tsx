"use client";

import { useTranslations } from "next-intl";

export function SearchBar({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const t = useTranslations("dashboard");

  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={t("search")}
      aria-label={t("search")}
      className="w-full max-w-md border rounded-lg px-4 py-2 text-sm bg-white"
    />
  );
}
