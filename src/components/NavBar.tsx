"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { signOut } from "next-auth/react";
import { LanguageSwitcher } from "./LanguageSwitcher";

const navItems = [
  { href: "/", label: "recipes", icon: "🍽️" },
  { href: "/calendar", label: "calendar", icon: "📅" },
  { href: "/shopping", label: "shopping", icon: "🛒" },
  { href: "/pantry", label: "pantry", icon: "📦" },
  { href: "/suggestions", label: "suggestions", icon: "✨" },
];

export function NavBar() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  // Remove locale prefix for active state matching
  const path = pathname.replace(/^\/(de|en)/, "") || "/";

  return (
    <nav className="bg-white border-b border-gray-200 px-4 py-3">
      <div className="max-w-7xl mx-auto flex items-center justify-between">
        <div className="flex items-center gap-1">
          {navItems.map((item) => {
            const isActive =
              item.href === "/"
                ? path === "/" || path === ""
                : path.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-indigo-100 text-indigo-700"
                    : "text-gray-600 hover:bg-gray-100"
                }`}
              >
                <span className="mr-1">{item.icon}</span>
                <span className="hidden sm:inline">{t(item.label)}</span>
              </Link>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <Link
            href="/settings"
            className="px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-100"
          >
            ⚙️
          </Link>
          <button
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-100"
          >
            {t("logout")}
          </button>
        </div>
      </div>
    </nav>
  );
}
