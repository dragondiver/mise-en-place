"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

const navItems = [
  { href: "/", label: "recipes", icon: "🍽️" },
  { href: "/calendar", label: "calendar", icon: "📅" },
  { href: "/shopping", label: "shopping", icon: "🛒" },
  { href: "/pantry", label: "pantry", icon: "📦" },
  { href: "/suggestions", label: "suggestions", icon: "✨" },
];

export function BottomNav() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const path = pathname.replace(/^\/(de|en)/, "") || "/";

  return (
    <nav
      className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-sm border-t border-gray-100"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="flex items-center justify-around h-14">
        {navItems.map((item) => {
          const isActive =
            item.href === "/"
              ? path === "/" || path === ""
              : path.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center gap-0.5 flex-1 py-1 transition-colors ${
                isActive ? "text-indigo-600" : "text-gray-400 active:text-gray-600"
              }`}
            >
              <span className="text-xl leading-none">{item.icon}</span>
              <span className={`text-[10px] font-medium ${isActive ? "text-indigo-600" : "text-gray-400"}`}>
                {t(item.label)}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
