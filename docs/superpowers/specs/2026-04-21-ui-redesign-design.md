# UI Redesign — Shell + Recipe List

**Date:** 2026-04-21  
**Scope:** Approach B — Shell (NavBar + BottomNav) + Recipe list page. Inner pages (calendar, shopping, pantry, suggestions, settings) are out of scope for this pass.

---

## Direction

Clean & modern — premium app feel (Notion/Linear). No serif fonts, no emoji icons, no indigo. Warm stone/amber palette, system sans-serif, refined hierarchy.

---

## Color & Token System

Replace all `indigo-*` Tailwind classes with `amber-*` / `stone-*` equivalents. No new CSS variables or custom properties needed — pure Tailwind utility classes throughout.

| Role | Old | New |
|------|-----|-----|
| Page background | `bg-gray-50` | `bg-stone-50` (`#fafaf9`) |
| Surface (cards) | `bg-white` | `bg-white` (unchanged) |
| Border | `border-gray-100` | `border-stone-200` (`#e7e5e4`) |
| Muted text | `text-gray-400/500` | `text-stone-400/500` |
| Primary text | `text-gray-900` | `text-stone-900` (`#1c1917`) |
| Accent subtle | `bg-indigo-50` | `bg-amber-100` (`#fef3c7`) |
| Accent default | `bg-indigo-600` | `bg-amber-600` (`#d97706`) |
| Accent text | `text-indigo-600/700` | `text-amber-800` (`#92400e`) |
| Active nav bg | `bg-indigo-50 text-indigo-700` | `bg-amber-100 text-amber-800` |

---

## Shell

### NavBar (desktop, `md:block`)

- **Brand mark:** Dark rounded square (`bg-stone-900 rounded-lg w-7 h-7`) containing the letter "M" in white, followed by "Mise en Place" in `font-semibold text-stone-900`
- **Nav links:** Each link shows a 15×15px SVG icon + text label. Active state: `bg-amber-100 text-amber-800`. Inactive: `text-stone-500 hover:text-stone-900 hover:bg-stone-50`
- **Right side:** "+ Rezept" primary button (`bg-stone-900 text-white rounded-lg text-sm`), user icon button (SVG, no emoji). Remove language switcher from the nav (move to settings page).
- **Height:** 52px (down from 56px). Shadow: `shadow-sm`.

### SVG Icons (used in both nav components)

| Tab | Icon (Heroicons / Lucide style) |
|-----|-------------------------------|
| Rezepte | List / menu lines |
| Kalender | Calendar rectangle |
| Einkauf | Shopping cart |
| Vorrat | Cube / package |
| Ideen | Sun / sparkle |

Use inline SVG in JSX (`viewBox="0 0 24 24"`, `stroke="currentColor"`, `stroke-width="2"`, `fill="none"`). No icon library dependency.

### BottomNav (mobile, `md:hidden`)

- Each tab: SVG icon (20×20px) + label (`text-[10px] font-semibold`)
- Active tab: amber pill background (`bg-amber-100 rounded-xl`) with `text-amber-800`
- Inactive: `text-stone-400`
- Height: 64px + `env(safe-area-inset-bottom)` padding
- Backdrop: `bg-white/95 backdrop-blur-sm`

---

## Recipe List Page (`[locale]/page.tsx`)

### Layout changes

- **Remove** the `grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4` grid
- **Replace** with a vertical `flex flex-col gap-1.5` list of `RecipeRow` components
- **Remove** `RecipeCard` from this page (keep the file for now in case it's used elsewhere; deprecate if not)

### Toolbar (replaces scattered filter controls)

A single toolbar row directly below the page heading:

```
[ 🔍 Suchen…                    ] [⭐ Favoriten] [Filter ▾]
```

- Search: full-width text input with search SVG icon, `bg-white border border-stone-200 rounded-lg`
- Favorites toggle pill: `bg-amber-100 text-amber-800` when active, `bg-white border border-stone-200 text-stone-500` when inactive
- Source filter: single "Filter" pill that opens a small dropdown (or cycles through options). Replaces the current row of 4 source filter buttons.

### RecipeRow component (new, replaces RecipeCard on list page)

Props identical to `RecipeCard` — same `Recipe` type, same `onToggleFavorite` callback.

Layout (horizontal, single row):

```
[ 44×44 thumb ] [ Title          ] [ ★ ]
                [ ⏱ 45 min · Tag ]
```

- **Thumb:** `w-11 h-11 rounded-lg object-cover flex-shrink-0`. If no `imageUrl`: warm gradient placeholder (`from-amber-100 to-stone-200`)
- **Title:** `text-sm font-semibold text-stone-900 truncate`
- **Meta line:** time in `text-xs text-stone-400`, then up to 1 tag pill (`bg-amber-100 text-amber-800 text-[10px] font-semibold rounded-full px-2`)
- **Star:** `text-amber-500` when favorite, `text-stone-300` when not. `button` element, `onClick` prevents link navigation.
- **Wrapper:** `Link` → recipe detail. `bg-white border border-stone-200 rounded-xl px-3 py-2.5 flex items-center gap-3 hover:border-stone-300 hover:shadow-sm transition-all`

### Page heading area

```
Meine Rezepte          [+ Rezept] [📷 Scan] [✨ Ideen]
12 Rezepte
```

- Title: `text-xl font-bold text-stone-900 tracking-tight`
- Count subtitle: `text-xs text-stone-400` below the title
- Action buttons on mobile: move "+ Rezept" to a floating action button (FAB) — `fixed bottom-20 right-4 z-40`, `bg-stone-900 text-white rounded-full w-12 h-12 flex items-center justify-center shadow-lg text-xl`. Scan + Ideen links removed from the heading on mobile (accessible via BottomNav Ideen tab). On desktop, keep the three action buttons in the heading row as-is.

---

## Files Changed

| File | Change |
|------|--------|
| `src/components/NavBar.tsx` | SVG icons, amber active state, new brand mark, "+ Rezept" CTA, remove LanguageSwitcher |
| `src/components/BottomNav.tsx` | SVG icons, amber active pill |
| `src/components/RecipeRow.tsx` | New component — compact list row |
| `src/app/[locale]/page.tsx` | Grid → list, new toolbar, use RecipeRow |
| `src/app/globals.css` | `background-color: #fafaf9` (stone-50) |
| `src/app/[locale]/layout.tsx` | `bg-stone-50` body class |

`RecipeCard.tsx` is **not deleted** — it may be used on inner pages. Leave it unchanged.

---

## Out of Scope

- Inner pages: calendar, shopping, pantry, suggestions, settings
- Dark mode updates (inner pages would be inconsistent anyway)
- LanguageSwitcher (move to settings — separate task)
- R2 image storage
- Any new features

---

## Implementation Notes

- Use the `frontend-design` skill when writing component code
- Use inline SVG — do not add an icon library
- Keep all i18n keys (`useTranslations`) — only visual changes, no copy changes
- Test on mobile viewport (375px) and desktop (1280px) before shipping
