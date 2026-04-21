# UI Redesign — Shell + Recipe List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Also required:** Use the `frontend-design` skill when writing component code (NavBar, BottomNav, RecipeRow).

**Goal:** Replace the indigo/emoji shell and recipe grid with a clean stone/amber palette, SVG icons, and compact list rows — covering NavBar, BottomNav, and the main recipe list page.

**Architecture:** Pure visual swap — no new routes, no API changes, no new dependencies. All indigo Tailwind classes become amber/stone equivalents. The RecipeCard grid is replaced by a new RecipeRow list component. The NavBar and BottomNav are rewritten with inline SVG icons.

**Tech Stack:** Next.js (App Router), Tailwind CSS v4, next-intl, next-auth, Vitest + @testing-library/react

---

## File Map

| File | Action | Responsibility |
|------|--------|----------------|
| `src/app/globals.css` | Modify | Body background → stone-50 |
| `src/app/[locale]/layout.tsx` | Modify | Body class → `bg-stone-50` |
| `src/components/NavBar.tsx` | Rewrite | Desktop nav with SVG icons + amber active state |
| `src/components/BottomNav.tsx` | Rewrite | Mobile nav with SVG icons + amber active pill |
| `src/components/RecipeRow.tsx` | Create | Compact list row component |
| `src/app/[locale]/page.tsx` | Modify | Grid → list, new toolbar, FAB on mobile |
| `__tests__/components/NavBar.test.tsx` | Create | Render + active state tests |
| `__tests__/components/BottomNav.test.tsx` | Create | Render + active state tests |
| `__tests__/components/RecipeRow.test.tsx` | Create | Render, favorite toggle, no-image fallback |

`src/components/RecipeCard.tsx` — **do not touch.** May be used on inner pages.

---

## Task 1: Foundation — colors and background

**Files:**
- Modify: `src/app/globals.css`
- Modify: `src/app/[locale]/layout.tsx`

No tests needed — these are single-value changes verified by a TypeScript build.

- [ ] **Step 1: Update globals.css background**

Replace the body background:

```css
/* src/app/globals.css */
@import "tailwindcss";

html {
  height: 100%;
  -webkit-text-size-adjust: 100%;
}

body {
  height: 100%;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
    "Helvetica Neue", Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  background-color: #fafaf9;
  color: #1c1917;
}
```

(Background changes from `#f9fafb` gray-50 to `#fafaf9` stone-50. Foreground changes from `#111827` to `#1c1917`.)

- [ ] **Step 2: Update layout.tsx body class**

In `src/app/[locale]/layout.tsx`, change line 33:

```tsx
// Before
<body className="bg-gray-50 min-h-screen">

// After
<body className="bg-stone-50 min-h-screen">
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add src/app/globals.css src/app/[locale]/layout.tsx
git commit -m "style: stone-50 background, stone-900 foreground base"
```

---

## Task 2: NavBar

**Files:**
- Rewrite: `src/components/NavBar.tsx`
- Create: `__tests__/components/NavBar.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `__tests__/components/NavBar.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/de" }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

import { NavBar } from "@/components/NavBar";

describe("NavBar", () => {
  it("renders all five nav items", () => {
    render(<NavBar />);
    expect(screen.getByText("recipes")).toBeInTheDocument();
    expect(screen.getByText("calendar")).toBeInTheDocument();
    expect(screen.getByText("shopping")).toBeInTheDocument();
    expect(screen.getByText("pantry")).toBeInTheDocument();
    expect(screen.getByText("suggestions")).toBeInTheDocument();
  });

  it("renders the brand mark with letter M", () => {
    render(<NavBar />);
    expect(screen.getByText("M")).toBeInTheDocument();
  });

  it("renders the add recipe button", () => {
    render(<NavBar />);
    expect(screen.getByText("+ Rezept")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run __tests__/components/NavBar.test.tsx
```

Expected: FAIL — `NavBar` renders emoji icons, not the expected elements.

- [ ] **Step 3: Rewrite NavBar.tsx**

```tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { signOut } from "next-auth/react";

const navItems = [
  {
    href: "/",
    label: "recipes",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-[15px] h-[15px] flex-shrink-0">
        <line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" />
      </svg>
    ),
  },
  {
    href: "/calendar",
    label: "calendar",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-[15px] h-[15px] flex-shrink-0">
        <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
      </svg>
    ),
  },
  {
    href: "/shopping",
    label: "shopping",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-[15px] h-[15px] flex-shrink-0">
        <circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
      </svg>
    ),
  },
  {
    href: "/pantry",
    label: "pantry",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-[15px] h-[15px] flex-shrink-0">
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
      </svg>
    ),
  },
  {
    href: "/suggestions",
    label: "suggestions",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-[15px] h-[15px] flex-shrink-0">
        <circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.22 4.22l2.12 2.12M17.66 17.66l2.12 2.12M2 12h3M19 12h3M4.22 19.78l2.12-2.12M17.66 6.34l2.12-2.12" />
      </svg>
    ),
  },
];

export function NavBar() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const path = pathname.replace(/^\/(de|en)/, "") || "/";

  return (
    <nav className="hidden md:block bg-white border-b border-stone-200 px-4 sticky top-0 z-50 shadow-sm">
      <div className="max-w-7xl mx-auto flex items-center h-[52px]">
        {/* Brand */}
        <Link href="/" className="flex items-center gap-2 mr-6 flex-shrink-0">
          <div className="w-7 h-7 bg-stone-900 rounded-lg flex items-center justify-center text-white text-sm font-bold select-none">
            M
          </div>
          <span className="font-semibold text-stone-900 tracking-tight">Mise en Place</span>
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
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-amber-100 text-amber-800"
                    : "text-stone-500 hover:text-stone-900 hover:bg-stone-50"
                }`}
              >
                {item.icon}
                {t(item.label)}
              </Link>
            );
          })}
        </div>

        {/* Right side */}
        <div className="flex items-center gap-2">
          <Link
            href="/recipes/new"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-stone-900 text-white text-sm font-medium rounded-lg hover:bg-stone-800 transition-colors"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
              <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            + Rezept
          </Link>
          <button
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="p-2 rounded-lg text-stone-400 hover:text-stone-900 hover:bg-stone-50 transition-colors"
            aria-label={t("logout")}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
              <circle cx="12" cy="8" r="4" /><path d="M20 21a8 8 0 1 0-16 0" />
            </svg>
          </button>
        </div>
      </div>
    </nav>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run __tests__/components/NavBar.test.tsx
```

Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/components/NavBar.tsx __tests__/components/NavBar.test.tsx
git commit -m "feat: rewrite NavBar with SVG icons and amber/stone palette"
```

---

## Task 3: BottomNav

**Files:**
- Rewrite: `src/components/BottomNav.tsx`
- Create: `__tests__/components/BottomNav.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `__tests__/components/BottomNav.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/de/calendar" }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

import { BottomNav } from "@/components/BottomNav";

describe("BottomNav", () => {
  it("renders all five tab labels", () => {
    render(<BottomNav />);
    expect(screen.getByText("recipes")).toBeInTheDocument();
    expect(screen.getByText("calendar")).toBeInTheDocument();
    expect(screen.getByText("shopping")).toBeInTheDocument();
    expect(screen.getByText("pantry")).toBeInTheDocument();
    expect(screen.getByText("suggestions")).toBeInTheDocument();
  });

  it("applies active classes to the calendar tab when on /calendar", () => {
    render(<BottomNav />);
    const calendarLink = screen.getByText("calendar").closest("a");
    expect(calendarLink?.className).toContain("bg-amber-100");
    expect(calendarLink?.className).toContain("text-amber-800");
  });

  it("does not apply active classes to inactive tabs", () => {
    render(<BottomNav />);
    const recipesLink = screen.getByText("recipes").closest("a");
    expect(recipesLink?.className).not.toContain("bg-amber-100");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run __tests__/components/BottomNav.test.tsx
```

Expected: FAIL — current BottomNav uses `text-indigo-600`, not `bg-amber-100`.

- [ ] **Step 3: Rewrite BottomNav.tsx**

```tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

const navItems = [
  {
    href: "/",
    label: "recipes",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
        <line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" />
      </svg>
    ),
  },
  {
    href: "/calendar",
    label: "calendar",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
        <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
      </svg>
    ),
  },
  {
    href: "/shopping",
    label: "shopping",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
        <circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
      </svg>
    ),
  },
  {
    href: "/pantry",
    label: "pantry",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
      </svg>
    ),
  },
  {
    href: "/suggestions",
    label: "suggestions",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
        <circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.22 4.22l2.12 2.12M17.66 17.66l2.12 2.12M2 12h3M19 12h3M4.22 19.78l2.12-2.12M17.66 6.34l2.12-2.12" />
      </svg>
    ),
  },
];

export function BottomNav() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const path = pathname.replace(/^\/(de|en)/, "") || "/";

  return (
    <nav
      className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-sm border-t border-stone-200"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="flex items-center h-16 px-1">
        {navItems.map((item) => {
          const isActive =
            item.href === "/"
              ? path === "/" || path === ""
              : path.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center gap-0.5 flex-1 py-1 mx-0.5 rounded-xl transition-colors ${
                isActive
                  ? "bg-amber-100 text-amber-800"
                  : "text-stone-400 active:text-stone-600"
              }`}
            >
              {item.icon}
              <span className="text-[10px] font-semibold">{t(item.label)}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run __tests__/components/BottomNav.test.tsx
```

Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/components/BottomNav.tsx __tests__/components/BottomNav.test.tsx
git commit -m "feat: rewrite BottomNav with SVG icons and amber active pill"
```

---

## Task 4: RecipeRow component

**Files:**
- Create: `src/components/RecipeRow.tsx`
- Create: `__tests__/components/RecipeRow.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `__tests__/components/RecipeRow.test.tsx`:

```tsx
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    <img src={src} alt={alt} />
  ),
}));

import { RecipeRow } from "@/components/RecipeRow";

const baseRecipe = {
  id: "r1",
  title: "Spaghetti Bolognese",
  description: "Classic Italian",
  imageUrl: null,
  prepTime: 20,
  cookTime: 25,
  tags: [{ tag: { name: "Pasta" } }],
  favorites: [],
};

describe("RecipeRow", () => {
  it("renders the recipe title", () => {
    render(<RecipeRow recipe={baseRecipe} onToggleFavorite={vi.fn()} />);
    expect(screen.getByText("Spaghetti Bolognese")).toBeInTheDocument();
  });

  it("renders total time (prepTime + cookTime)", () => {
    render(<RecipeRow recipe={baseRecipe} onToggleFavorite={vi.fn()} />);
    expect(screen.getByText(/45/)).toBeInTheDocument();
  });

  it("renders the first tag", () => {
    render(<RecipeRow recipe={baseRecipe} onToggleFavorite={vi.fn()} />);
    expect(screen.getByText("Pasta")).toBeInTheDocument();
  });

  it("shows gradient placeholder when imageUrl is null", () => {
    const { container } = render(
      <RecipeRow recipe={baseRecipe} onToggleFavorite={vi.fn()} />
    );
    const placeholder = container.querySelector(".from-amber-100");
    expect(placeholder).toBeTruthy();
  });

  it("shows image when imageUrl is set", () => {
    const recipe = { ...baseRecipe, imageUrl: "/photo.jpg" };
    render(<RecipeRow recipe={recipe} onToggleFavorite={vi.fn()} />);
    expect(screen.getByAltText("Spaghetti Bolognese")).toBeInTheDocument();
  });

  it("calls onToggleFavorite with correct args when star is clicked", () => {
    const onToggle = vi.fn();
    render(
      <RecipeRow
        recipe={{ ...baseRecipe, favorites: [{ userId: "u1" }] }}
        onToggleFavorite={onToggle}
      />
    );
    const star = screen.getByRole("button");
    fireEvent.click(star);
    expect(onToggle).toHaveBeenCalledWith("r1", true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run __tests__/components/RecipeRow.test.tsx
```

Expected: FAIL — `RecipeRow` does not exist yet.

- [ ] **Step 3: Create RecipeRow.tsx**

```tsx
"use client";

import Link from "next/link";
import Image from "next/image";
import { useTranslations } from "next-intl";

type RecipeTag = { tag: { name: string } };
type RecipeFavorite = { userId: string };

type Recipe = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  prepTime: number | null;
  cookTime: number | null;
  tags: RecipeTag[];
  favorites: RecipeFavorite[];
};

export function RecipeRow({
  recipe,
  onToggleFavorite,
}: {
  recipe: Recipe;
  onToggleFavorite: (id: string, isFav: boolean) => void;
}) {
  const t = useTranslations("recipe");
  const isFavorite = recipe.favorites.length > 0;
  const totalTime = (recipe.prepTime || 0) + (recipe.cookTime || 0);
  const firstTag = recipe.tags[0]?.tag.name;

  return (
    <Link
      href={`/recipes/${recipe.id}`}
      className="bg-white border border-stone-200 rounded-xl px-3 py-2.5 flex items-center gap-3 hover:border-stone-300 hover:shadow-sm transition-all duration-150"
    >
      {/* Thumbnail */}
      {recipe.imageUrl ? (
        <div className="relative w-11 h-11 flex-shrink-0">
          <Image
            src={recipe.imageUrl}
            alt={recipe.title}
            fill
            className="object-cover rounded-lg"
          />
        </div>
      ) : (
        <div className="w-11 h-11 flex-shrink-0 rounded-lg bg-gradient-to-br from-amber-100 to-stone-200" />
      )}

      {/* Info */}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-stone-900 truncate">{recipe.title}</p>
        <div className="flex items-center gap-1.5 mt-0.5">
          {totalTime > 0 && (
            <span className="text-xs text-stone-400">⏱ {totalTime} {t("minutes")}</span>
          )}
          {firstTag && (
            <span className="text-[10px] font-semibold bg-amber-100 text-amber-800 rounded-full px-2 py-0.5">
              {firstTag}
            </span>
          )}
        </div>
      </div>

      {/* Star */}
      <button
        onClick={(e) => {
          e.preventDefault();
          onToggleFavorite(recipe.id, isFavorite);
        }}
        className={`text-lg flex-shrink-0 transition-colors ${
          isFavorite ? "text-amber-500" : "text-stone-300 hover:text-amber-400"
        }`}
        aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
      >
        {isFavorite ? "★" : "☆"}
      </button>
    </Link>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run __tests__/components/RecipeRow.test.tsx
```

Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add src/components/RecipeRow.tsx __tests__/components/RecipeRow.test.tsx
git commit -m "feat: add RecipeRow compact list component with amber/stone styling"
```

---

## Task 5: Recipe list page

**Files:**
- Modify: `src/app/[locale]/page.tsx`

No new unit tests — behavior (fetch, filter, favorite toggle) is unchanged. Verify manually in browser after.

- [ ] **Step 1: Run existing tests to establish baseline**

```bash
npx vitest run
```

Expected: all existing tests pass. Note the count.

- [ ] **Step 2: Rewrite page.tsx**

Replace the full content of `src/app/[locale]/page.tsx`:

```tsx
"use client";

import { useEffect, useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { RecipeRow } from "@/components/RecipeRow";
import { TagFilter } from "@/components/TagFilter";

type Recipe = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  prepTime: number | null;
  cookTime: number | null;
  tags: { tag: { name: string } }[];
  favorites: { userId: string }[];
};

const SOURCE_OPTIONS = [
  { value: null, labelKey: "allSources" },
  { value: "manual", labelKey: "manual" },
  { value: "ai_generated", labelKey: "ai_generated" },
  { value: "scanned", labelKey: "scanned" },
] as const;

export default function DashboardPage() {
  const t = useTranslations("dashboard");
  const tRecipe = useTranslations("recipe");
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [search, setSearch] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);
  const [allTags, setAllTags] = useState<string[]>([]);

  useEffect(() => {
    fetch("/api/tags")
      .then((r) => (r.ok ? r.json() : []))
      .then((tags: { name: string }[]) => setAllTags(tags.map((t) => t.name)))
      .catch(() => {});
  }, []);

  const fetchRecipes = useCallback(async () => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (selectedTag) params.set("tag", selectedTag);
    if (favoritesOnly) params.set("favorites", "true");
    if (sourceFilter) params.set("source", sourceFilter);
    const res = await fetch(`/api/recipes?${params}`);
    if (!res.ok) return;
    const data: Recipe[] = await res.json();
    setRecipes(data);
  }, [search, selectedTag, favoritesOnly, sourceFilter]);

  useEffect(() => {
    fetchRecipes();
  }, [fetchRecipes]);

  const toggleFavorite = useCallback(async (recipeId: string, isFav: boolean) => {
    await fetch(`/api/recipes/${recipeId}/favorite`, {
      method: isFav ? "DELETE" : "POST",
    });
    fetchRecipes();
  }, [fetchRecipes]);

  // Cycle through source filter options on each click
  const cycleSourceFilter = useCallback(() => {
    const currentIndex = SOURCE_OPTIONS.findIndex((o) => o.value === sourceFilter);
    const next = SOURCE_OPTIONS[(currentIndex + 1) % SOURCE_OPTIONS.length];
    setSourceFilter(next.value);
  }, [sourceFilter]);

  const activeSourceLabel = SOURCE_OPTIONS.find((o) => o.value === sourceFilter);

  return (
    <div className="space-y-4">
      {/* Heading */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-stone-900 tracking-tight">{t("title")}</h1>
          {recipes.length > 0 && (
            <p className="text-xs text-stone-400 mt-0.5">{recipes.length} Rezepte</p>
          )}
        </div>
        {/* Desktop action buttons */}
        <div className="hidden md:flex gap-2">
          <Link
            href="/recipes/new"
            className="bg-stone-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-stone-800 transition-colors"
          >
            + {t("addRecipe")}
          </Link>
          <Link
            href="/recipes/scan"
            className="bg-white border border-stone-200 px-4 py-2 rounded-lg text-sm text-stone-600 hover:bg-stone-50 transition-colors"
          >
            📷 {t("scanRecipe")}
          </Link>
          <Link
            href="/suggestions"
            className="bg-white border border-stone-200 px-4 py-2 rounded-lg text-sm text-stone-600 hover:bg-stone-50 transition-colors"
          >
            ✨ {t("aiSuggestion")}
          </Link>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-2">
        {/* Search */}
        <div className="flex-1 flex items-center gap-2 bg-white border border-stone-200 rounded-lg px-3 py-2">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 text-stone-400 flex-shrink-0">
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("search") ?? "Suchen…"}
            className="flex-1 text-sm text-stone-900 placeholder:text-stone-400 outline-none bg-transparent"
          />
        </div>

        {/* Favorites toggle */}
        <button
          onClick={() => setFavoritesOnly(!favoritesOnly)}
          className={`px-3 py-2 text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
            favoritesOnly
              ? "bg-amber-100 text-amber-800"
              : "bg-white border border-stone-200 text-stone-500 hover:bg-stone-50"
          }`}
        >
          ⭐ {t("favorites")}
        </button>

        {/* Source filter (cycles) */}
        <button
          onClick={cycleSourceFilter}
          className={`px-3 py-2 text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
            sourceFilter !== null
              ? "bg-amber-100 text-amber-800"
              : "bg-white border border-stone-200 text-stone-500 hover:bg-stone-50"
          }`}
        >
          {activeSourceLabel ? tRecipe(activeSourceLabel.labelKey) : "Filter"}
        </button>
      </div>

      {/* Tag filter */}
      {allTags.length > 0 && (
        <TagFilter tags={allTags} selected={selectedTag} onSelect={setSelectedTag} />
      )}

      {/* Recipe list */}
      {recipes.length === 0 ? (
        <p className="text-stone-400 text-center py-12">{t("noRecipes")}</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {recipes.map((recipe) => (
            <RecipeRow
              key={recipe.id}
              recipe={recipe}
              onToggleFavorite={toggleFavorite}
            />
          ))}
        </div>
      )}

      {/* Mobile FAB — "+ Rezept" */}
      <Link
        href="/recipes/new"
        className="md:hidden fixed bottom-20 right-4 z-40 w-12 h-12 bg-stone-900 text-white rounded-full flex items-center justify-center shadow-lg hover:bg-stone-800 transition-colors text-xl"
        aria-label={t("addRecipe")}
      >
        +
      </Link>
    </div>
  );
}
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 4: Run all tests to confirm no regressions**

```bash
npx vitest run
```

Expected: same count as Step 1, all passing.

- [ ] **Step 5: Start dev server and verify visually**

```bash
npm run dev
```

Check on two viewports:

| Viewport | What to verify |
|----------|---------------|
| 375px mobile | Bottom nav has SVG icons + labels, amber active pill; FAB appears above nav; recipe list is vertical rows |
| 1280px desktop | Top nav has dark brand mark, SVG links, amber active, "+ Rezept" button; recipe list is vertical rows |

Log in as `koch@example.com` / `Rezept123456!` if testing against local DB.

- [ ] **Step 6: Commit**

```bash
git add src/app/[locale]/page.tsx
git commit -m "feat: recipe list — grid to compact rows, unified toolbar, mobile FAB"
```

---

## Task 6: Full test run + push

- [ ] **Step 1: Run full test suite**

```bash
npx vitest run
```

Expected: all tests pass.

- [ ] **Step 2: TypeScript final check**

```bash
npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 3: Push**

```bash
git push origin main
```

Railway will auto-deploy. Verify production at https://mise-en-place-production.up.railway.app after deploy completes (~2 min).
