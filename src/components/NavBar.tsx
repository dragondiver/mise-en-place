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
  const path = pathname.replace(/^\/(de|en)/, "") || "/";

  return (
    <nav className="hidden md:block bg-white border-b border-gray-100 px-4 py-0 sticky top-0 z-50 shadow-sm">
      <div className="max-w-7xl mx-auto flex items-center justify-between h-14">
        {/* Brand */}
        <Link href="/" className="flex items-center gap-2 mr-6 flex-shrink-0">
          <span className="text-xl">👨‍🍳</span>
          <span className="font-semibold text-gray-900 hidden sm:block tracking-tight">
            Mise en Place
          </span>
        </Link>

        {/* Nav links */}
        <div className="flex items-center gap-0.5 flex-1">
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
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-gray-500 hover:text-gray-900 hover:bg-gray-50"
                }`}
              >
                <span className="sm:hidden text-base">{item.icon}</span>
                <span className="hidden sm:inline">{t(item.label)}</span>
              </Link>
            );
          })}
        </div>

        {/* Right side */}
        <div className="flex items-center gap-1">
          <LanguageSwitcher />
          <Link
            href="/settings"
            className="p-2 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-50 transition-colors"
            aria-label="Settings"
          >
            ⚙️
          </Link>
          <button
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="px-3 py-2 rounded-lg text-sm text-gray-500 hover:text-gray-900 hover:bg-gray-50 transition-colors"
          >
            {t("logout")}
          </button>
        </div>
      </div>
    </nav>
  );
}
