---
title: Mise en Place
version: 1.1
updated: 2026-05-09
register: product
north-star: Ein gut geführtes Notizbuch in der Küche
---

## Creative Direction

**North Star:** Ein gut geführtes Notizbuch in der Küche — geordnet, vertraut, leicht patiniert. Kein Hochglanz, keine Cleverness. Die App verschwindet hinter der Aufgabe.

**Scene:** Jemand steht am Herd, Smartphone in der Hand, drei Minuten bis das Wasser kocht. Jede Interaktion muss mit einem Daumen funktionieren.

**Color character:** Provence — das staubige Goldgelb von Sonnenblumenfeldern (Amber), das warme Grau-Beige von Kalksteinmauern (Stone), ein Hauch Lavendel als Akzent (Indigo). Kein Plastik, kein Tech-Blau.

**Anti-patterns:** Kein SaaS-Dashboard-Weiß. Keine neonhellen Akzente. Keine Animation um der Animation willen.

---

## Color System

**Strategy:** Restrained — tinted neutrals (Stone) tragen 85 % der Oberfläche. Amber ist der einzige primäre Akzent (aktive States, Tags, Favoriten). Indigo taucht nur bei interaktiven Elementen zweiter Ordnung auf (Spinner, Filter-active).

```css
/* Backgrounds */
--color-bg:        oklch(98% 0.003 75);   /* #fafaf9 stone-50 — Kalkstein */
--color-surface:   oklch(100% 0 0);        /* #ffffff — Papier */
--color-surface-2: oklch(97% 0.004 75);   /* stone-100 — leicht abgehobene Fläche */

/* Text */
--color-text:      oklch(19% 0.006 75);   /* #1c1917 stone-900 */
--color-text-2:    oklch(51% 0.010 75);   /* #78716c stone-500 */
--color-text-muted:oklch(67% 0.009 75);   /* #a8a29e stone-400 */

/* Borders */
--color-border:    oklch(91% 0.005 75);   /* #e7e5e0 stone-200 */
--color-border-2:  oklch(86% 0.007 75);   /* stone-300 — hover/focus */

/* Amber — Provence Sonnenblume */
--color-amber-subtle: oklch(96% 0.060 90);  /* amber-100 — aktive Nav BG */
--color-amber:        oklch(77% 0.160 90);  /* amber-500 — Favoriten-Stern */
--color-amber-text:   oklch(47% 0.120 70);  /* amber-800 — Text auf amber-subtle */

/* Indigo — Provence Lavendel */
--color-indigo:    oklch(52% 0.220 270);  /* indigo-600 — Spinner, Filter-active */
--color-indigo-bg: oklch(95% 0.040 270);  /* indigo-50 (hypothetical) */

/* Semantic */
--color-danger:    oklch(62% 0.200 25);   /* red-500 */
```

**Light/dark:** Aktuell nur Light. Die Küchen-Scene (taghelle Küche, direktes Sonnenlicht) bestätigt Light als primäre Erfahrung. Dark ist kein Roadmap-Item.

---

## Typography

**Font pairing: Bistro** — `Tenor Sans` (Display, H1, Wordmark) + `DM Sans` (Body, alles andere). Geladen von Google Fonts via `next/font/google`. Fallback: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` (Body) / `Cormorant Garamond, Georgia, serif` (Display).

- `--font-sans`: `DM Sans` — geometrisch, freundlich, sehr lesbar in kleinen Größen
- `--font-display`: `Tenor Sans` — breit, leicht geflart, Bistro/Menükarten-Register

**Rendering:** `-webkit-font-smoothing: antialiased` + `-moz-osx-font-smoothing: grayscale`.

**Scale (Tailwind):**

| Role | Class | Size | Weight | Usage |
|---|---|---|---|---|
| Page title | `text-xl font-semibold` | 20px | 600 | Seitenüberschriften |
| Section heading | `text-base font-semibold` | 16px | 600 | Gruppen, Kartenköpfe |
| Body | `text-sm` | 14px | 400 | Fließtext, Beschreibungen |
| Label | `text-xs font-medium` | 12px | 500 | Metadaten, Zeitangaben |
| Micro | `text-[10px] font-semibold` | 10px | 600 | BottomNav Labels, MealSlot-Typ |

**Line length:** Body-Inhalte ≤ max-w-prose (65ch) wo möglich. Im Kalender-Grid entfällt diese Regel.

---

## Spacing & Layout

**Base unit:** 4px (Tailwind default). Spacing durch den 4px-Raster.

**Content max-width:** `max-w-7xl` (1280px), zentriert mit `mx-auto`.

**Page padding:**
- Desktop: `px-4` bis `px-6`
- Mobile: `max(1rem, env(safe-area-inset-left/right))` — safe area aware

**Key heights:**
- Desktop NavBar: `h-[52px]`
- Mobile BottomNav: `h-16` + `env(safe-area-inset-bottom)`
- Page bottom padding mobile: `pb-24` (BottomNav-Freiraum)

**Border radius:**
- `rounded` (4px) — inputs, kleine Elemente
- `rounded-lg` (8px) — Karten, Buttons, MealSlots
- `rounded-xl` (12px) — RecipeCard, BottomNav-Items
- `rounded-full` — Pill-Tags

**Elevation:**
- `shadow-sm` — NavBar default
- `shadow-md` — RecipeCard hover
- Keine tieferen Schatten (kein Material-Design-Stack)

---

## Components

### RecipeCard
- `bg-white rounded-xl border border-stone-200`
- Hover: `shadow-md border-stone-300`
- Image placeholder: `bg-gradient-to-br from-amber-50 to-stone-100`
- Image hover: `scale-105 duration-300`
- Tags: `px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full text-xs font-medium`
- Overflow-Tags: `bg-stone-100 text-stone-400`

### Navigation (Desktop NavBar)
- `bg-white border-b border-stone-200 sticky top-0 shadow-sm`
- Brand mark: `w-7 h-7 bg-stone-900 rounded-lg text-white font-bold` — "M"
- Active item: `bg-amber-100 text-amber-800 rounded-lg`
- Inactive: `text-stone-500 hover:text-stone-900 hover:bg-stone-50`

### Navigation (Mobile BottomNav)
- `bg-white/95 backdrop-blur-sm border-t border-stone-200 fixed bottom-0`
- Item active: `bg-amber-100 text-amber-800 rounded-xl`
- Item inactive: `text-stone-400`
- Icon: `w-5 h-5` — stroke, kein fill
- Label: `text-[10px] font-semibold`

### TagFilter (Pill-Buttons)
- Default: `bg-stone-100 text-stone-700 hover:bg-stone-200 rounded-full`
- Active: `bg-indigo-600 text-white rounded-full`

### MealSlot (Kalender)
- `border rounded-lg p-1.5 min-h-[52px]`
- Typ-Label: `text-[10px] text-stone-400`
- Add-Button: `text-xs text-stone-400 hover:text-indigo-600`
- Remove-Button: `text-stone-300 hover:text-red-500`

### Spinner
- `text-indigo-600 animate-spin`
- Track: `opacity-20`

### Buttons (allgemein)
- Primary: implizit durch Kontext (Submit-Buttons in Forms)
- Icon-Button: `p-2 border rounded-lg hover:bg-stone-50 text-stone-500`
- Minimum touch target: 44×44px

### Form inputs
- `border border-stone-300 rounded-lg px-3 py-2 text-sm`
- Focus: `outline-none ring-2 ring-indigo-500`

---

## Motion & Interaction

**Philosophy:** Reduced. Jede Animation hat einen funktionalen Grund — Richtung signalisieren, Status kommunizieren, Übergang erklären. Kein Dekor.

**Transition defaults:**
- `transition-colors` (Farb-Hover): sofort (keine Dauer nötig)
- `transition-all duration-200` — Karten-Hover
- `transition-transform duration-300` — Image-Zoom in RecipeCard

**Loading:** `animate-spin` für Spinner — einzige laufende Animation.

**Reduced motion:** `@media (prefers-reduced-motion: reduce)` ist noch nicht explizit implementiert. Roadmap-Item.

**Hover patterns:**
- Karten: Schatten + Border-Verdunkelung + sanftes Image-Zoom
- Nav-Items: Farb-Übergang (stone-50 BG)
- Buttons: Farb-Übergang, kein Transform
