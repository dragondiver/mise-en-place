"use client";

import { useLocale } from "next-intl";
import { usePathname, useRouter } from "next/navigation";

export function LanguageSwitcher() {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();

  function switchLocale(newLocale: string) {
    // Replace the locale prefix in the current path
    const newPath = pathname.replace(new RegExp(`^/(de|en)`), `/${newLocale}`);
    router.push(newPath);
  }

  return (
    <button
      onClick={() => switchLocale(locale === "de" ? "en" : "de")}
      className="px-2 py-1 rounded border text-xs font-medium text-gray-600 hover:bg-gray-100"
    >
      {locale === "de" ? "EN" : "DE"}
    </button>
  );
}
