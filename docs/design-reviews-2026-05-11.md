# Design Reviews — 2026-05-11

Method: impeccable critique skill, register `product`.
Each page: parallel LLM design-director assessment + automated CLI scan (CLI returned 0 findings for all pages — no hard structural violations).
Source truth: live production at `mise-en-place-production.up.railway.app`.
North Star: *"Ein gut geführtes Notizbuch in der Küche"*

---

## Summary Scores

| Page | Score /40 | Band |
|------|-----------|------|
| `/de/calendar` | 30 | Good (recently redesigned, benchmark) |
| `/de/settings` | 24 | Needs affordance work |
| `/de/shopping` | 23 | Needs work |
| `/de` (Rezepte) | 22 | Needs work |
| `/de/suggestions` | 21 | Needs rethinking |

---

## Cross-Page Top 5 Priorities

In order of impact × effort:

1. **H1 consistency (all pages):** Three different h1 treatments. Fix: `text-2xl font-semibold` + Tenor Sans via `font-display` CSS variable, applied everywhere.
2. **Recipes filter chrome:** ~14 controls above the first recipe. Fix: tag wall → single "Tags · N" pill that opens a sheet. Source filter → three toggle pills.
3. **Settings edit affordances:** Editable fields look identical to static text on mobile. Fix: pencil icon or subtly bordered chip on name/email/family name.
4. **Suggestions page inversion:** Empty prompt boxes + spinner = pure AI theater; violates Principle 3. Fix: page loads with 3-6 suggestions already on screen.
5. **Shopping delete safety:** Silent irreversible deletes in the dominant thumb zone during supermarket use. Fix: undo toast for item delete; confirm dialog for list delete.

---

## `/de` — Rezepte

### Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of System Status | 2 | No live count during filtering; no debounce indicator on search |
| 2 | Match System / Real World | 2 | Cycling source filter is engineer-logic, not cook-logic |
| 3 | User Control and Freedom | 2 | clearFilters() only appears in empty state; no active-filter chips with × |
| 4 | Consistency and Standards | 2 | Three "active" pill colors: amber (source), indigo (tags), stone — same toolbar |
| 5 | Error Prevention | 3 | Few destructive actions on this page |
| 6 | Recognition Rather Than Recall | 1 | Bare ⭐ emoji button; cycling source filter requires remembering current state |
| 7 | Flexibility and Efficiency | 2 | No sort control, no recently-viewed, no keyboard shortcuts |
| 8 | Aesthetic and Minimalist Design | 2 | ~19 decision points before first recipe; 5-action FAB is a hamburger in disguise |
| 9 | Error Recovery | 3 | Empty-state with filters is well-written |
| 10 | Help and Documentation | 3 | PageHelp next to h1 is a good pattern |
| **Total** | | **22/40** | **Needs work** |

### Anti-Patterns Verdict

**Partial.** No hard violations. But the composition — amber tag pill + 4:3 photo + clock icon + kcal line under a hairline + `bg-gradient-to-br` gradient placeholder + black FAB — is the canonical LLM recipe-app template. Individually defensible; collectively a tell.

Specific offender: `RecipeCard.tsx` L69-72. The gradient placeholder (`bg-gradient-to-br from-amber-50 to-stone-100` + plate icon) is decorative gradient — banned pattern in spirit.

### What's Working

1. **Photography-forward grid.** Images do the browsing; `group-hover:scale-105` is restrained and correct.
2. **Empty states.** Different copy + CTA for "no results" vs. "no recipes yet" (`page.tsx` L264-294). Recipe count only appears when there are results.
3. **Bottom navigation.** Amber active state, correct icon scale, safe-area aware — strongest component in the app.

### Priority Issues

**[P1] Source-filter is a hidden state machine**
`page.tsx` L146-150, L243-252. One button cycles `Alle → Manuell → KI-generiert → Gescannt → Alle`. No escape, no jump-to-state. Label "Alle" gives no context.
*Fix:* Three inline toggle pills `Manuell / KI / Foto` or a "Quelle ▾" popover. Any state reachable in one tap, clearable in one tap.
*→ `$impeccable shape source-filter`*

**[P2] ~14 filter elements above the first recipe row**
Search + star + source cycle + help + 8 tag chips + "+34 weitere" — everything before any recipe. Violates "Küche first."
*Fix:* Collapse tag row to a single `⬦ Filter` pill (count badge when active). Active filters as dismissible chips below search, only when applied. Rest state: 3 controls.
*→ `$impeccable distill recipes filter-system`*

**[P3] FAB has 5 options — primary path undecided**
`page.tsx` L46-78. Expanding `+` shows 5 entry points. "Geschwindigkeit ist Funktion" requires picking one.
*Fix:* Make `+` go directly to camera scan (kitchen-native gesture). Other 4 paths move to `…` secondary menu or their respective feature pages.
*→ `$impeccable shape add-recipe-primary-action`*

**[P4] Tenor Sans inaudible at `text-xl` (20px)**
`page.tsx` L160. Display serifs need ≥28px to assert; at 20px Tenor looks like a slightly off sans.
*Fix:* `text-3xl` minimum on all page h1s.
*→ `$impeccable typeset`*

**[P5] RecipeCard reads dashboard, not notebook**
kcal stripe under a hairline (L108-114), stone-400 description (L88), gradient placeholder (L69-72) — nutrition-label aesthetic. Nothing says "this family's recipes."
*Fix:* Remove kcal from list view. Description → `text-stone-600`. Replace gradient placeholder with flat `bg-stone-100` + first-letter monogram.
*→ `$impeccable polish RecipeCard`*

### Persona Red Flags

**Marta (Küche, 3 min):** 14 filter controls on open. Doesn't know which of 4 source states she's in. Taps the star ambiguously. No sort by "zuletzt gekocht" — 40 recipes = 20 scrolls.

**Florian (Rezept hinzufügen):** 5 FAB options, none clearly labelled for "I found this on Instagram." 3–4 seconds of uncertainty.

### Minor Observations

- `aria-label="Add to favorites"` in English on a German page (`RecipeCard.tsx` L82)
- ⭐ emoji in toolbar vs. SVG StarIcon on cards — two different star representations
- `gap-4` on card grid vs `gap-2` on toolbar — inconsistent spacing rhythm
- `text-[10px]` tag font (L100, 105) below readable threshold for kitchen conditions
- 42 total tags — needs grouping or search, not "+34 weitere"
- No sort control anywhere

---

## `/de/shopping` — Einkaufsliste

### Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of System Status | 3 | Spinner, progress bar, optimistic toggle — solid |
| 2 | Match System / Real World | 2 | "Aus Kalender generieren" is product-speak, not kitchen-speak |
| 3 | User Control and Freedom | 2 | No undo for delete-item or delete-list; both silent and irreversible |
| 4 | Consistency and Standards | 3 | Same ✕ glyph for item delete and list delete — different blast radius, same icon |
| 5 | Error Prevention | 1 | Card-header ✕ wipes entire list silently; right-thumb zone in supermarket |
| 6 | Recognition Rather Than Recall | 3 | Ingredient autocomplete good; unit labels localized; category sort family-defined |
| 7 | Flexibility and Efficiency | 2 | No swipe-to-check, no "check all in category", no bulk actions |
| 8 | Aesthetic and Minimalist Design | 2 | ~10 decision points before first item; two competing add-paths above fold |
| 9 | Error Recovery | 2 | Red text only on errors; delete has no recovery path |
| 10 | Help and Documentation | 3 | PageHelp present |
| **Total** | | **23/40** | **Needs work** |

### Anti-Patterns Verdict

**Partial.** Stone palette + single amber progress bar is genuinely restrained. But the structure — generate form + scan button + list header + add form — is a config-panel-plus-payload layout. The list is the afterthought. First-fold chrome-to-content ratio: ~2.3:1.

### What's Working

1. **Optimistic checkbox toggling.** Instant response, rollback on failure. Core task is right.
2. **Category ordering by family preference.** Supermarket-aisle sorting is a specific, thoughtful feature.
3. **Amber progress bar.** Single well-placed accent; glanceable "how much left."

### Priority Issues

**[P1] Delete buttons are landmines for one-handed supermarket use**
`ShoppingListView.tsx` :514-520 (delete list) and :583-589 (delete item). Silent, optimistic destruction with no undo. List delete = top-right card header = dominant right thumb zone.
*Fix:* Item delete → swipe-left gesture or long-press. List delete → 5-second undo toast. Different visual treatments to distinguish blast radii.
*→ `$impeccable harden shopping delete-actions`*

**[P2] Persistent AddItemForm steals the prime fold**
`:541-543`. Three inputs + CTA above the first item, every visit. Adding manually is rare; reading is the entire supermarket task.
*Fix:* Collapse to a single `+ Zutat hinzufügen` row at the bottom of the list. Expand on tap.
*→ `$impeccable distill shopping add-form`*

**[P3] Generation controls dominate even when a list exists**
`:414-465`. "Aus Kalender generieren" + "Liste scannen" are once-per-week actions living permanently above the list.
*Fix:* When a list exists with unchecked items, collapse to a quiet `↺ Neu generieren · Liste scannen` text-link in stone-400. Full form only when no list exists.
*→ `$impeccable distill shopping generation-controls`*

**[P4] Hierarchy inverted — chrome louder than items**
Card header bold + large date + three icons + progress bar. Category labels: 11px uppercase stone-400. Item names: 14px stone-800. Metadata screams, items whisper.
*Fix:* Category labels → `text-sm font-medium text-stone-700` with more breathing room. Item name → `text-base`. Card header date → one quiet `text-xs text-stone-400` line.
*→ `$impeccable typeset shopping`*

**[P5] No completion moment when all items are checked**
When the last item is crossed off, the list shows everything in stone-400 strikethrough. No emotional payoff.
*Fix:* When `done === total`, show `Alles erledigt ✓` band in amber-50 with gentle fade-in.
*→ `$impeccable delight shopping completion-state`*

### Persona Red Flags

**Marta im Supermarkt:** Accidentally hits top-right card ✕ (dominant thumb zone). Entire list gone. No undo.

**Florian vor dem Einkauf:** Taps ✕ on a wrongly-added item. Gone immediately. Notices in aisle 3.

### Minor Observations

- Literal `✕` glyph mixed with SVG icons elsewhere
- `aria-label` on delete-item reuses `t("scan.removeItem")` — wrong i18n key
- `onMouseDown` on autocomplete (:104) — unreliable on iOS Safari; use `onPointerDown`
- Card uses `bg-white`; `bg-stone-50` would be more paper-like
- Refresh button semantics unclear ("Aktualisieren" von was?)
- Category labels lack consistent top spacing — blur together at scroll speed

---

## `/de/suggestions` — KI-Vorschläge

### Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of System Status | 3 | Spinner exists but generic; no estimate |
| 2 | Match System / Real World | 1 | "Cuisine" / "Generieren" names the technology, not the user's goal |
| 3 | User Control and Freedom | 3 | Verwerfen-button exists; no edit-before-save |
| 4 | Consistency and Standards | 2 | Prompt-box pattern alien to notebook metaphor |
| 5 | Error Prevention | 3 | Double-submit guard; rate-limit handled |
| 6 | Recognition Rather Than Recall | 2 | Empty inputs require user to invent from scratch |
| 7 | Flexibility and Efficiency | 1 | Page loads empty — user must work before seeing anything |
| 8 | Aesthetic and Minimalist Design | 2 | Two empty boxes + black CTA + spinner = OpenAI Playground layout |
| 9 | Error Recovery | 2 | Raw `JSON.stringify(errBody)` leaked to UI on save error |
| 10 | Help and Documentation | 2 | No context about what the AI draws from |
| **Total** | | **21/40** | **Needs rethinking** |

### Anti-Patterns Verdict

**YES — textbook violation of Design Principle 3.** Page labels the mechanism ("KI-Vorschläge"), stages interaction as prompt-response, shows explicit spinner during generation. Every element violates "KI verschwindet im Hintergrund." The page is about the AI instead of for the user.

### What's Working

1. Generated recipe output (numbered amber step badges, tabular-nums amounts) feels notebook-like — the *output* is right, the *input framing* isn't.
2. Rate-limit error copy is concrete, not generic.
3. Save → redirect to recipe detail closes the loop cleanly.

### Priority Issues

**[P1] Kill the empty prompt boxes**
L112-127. Two blank inputs + black CTA is the canonical AI-demo anti-pattern; directly violates Principle 3.
*Fix:* Page loads with 3-6 server-rendered suggestions already on screen. "Cuisine" + "Preferences" become optional refinement chips. Generate form moves to secondary "Andere Ideen" button.
*→ `$impeccable shape suggestions-page`*

**[P2] Loading state is tech theater**
L138: `<Spinner>` inside "Generieren..." button — exactly what Principle 3 forbids.
*Fix:* Replace with optimistic skeleton cards matching the recipe shape.
*→ `$impeccable animate suggestions-loading`*

**[P3] "Aus deiner Sammlung" incoherent without context**
L209-220. A bare grid of owned recipes under an AI page reads as filler.
*Fix:* Remove it, or add a contextual reason per card ("Lange nicht gekocht", "Passt zur Jahreszeit").
*→ `$impeccable clarify suggestions-collection`*

**[P4] Raw JSON error in UI**
`saveError` renders `JSON.stringify(errBody)` to end users.
*Fix:* Map known error codes to German copy; fall back to "Speichern fehlgeschlagen."
*→ `$impeccable harden suggestions-error-handling`*

**[P5] Generated recipe is read-only before save**
L183. AI output is never perfect; users will want to tweak before committing.
*Fix:* Inline-editable title, ingredient amounts, and step text in the preview.
*→ `$impeccable craft suggestions-editable-preview`*

### Persona Red Flags

**Marta (Abendessen planen):** Opens page, sees two blank boxes. She doesn't know what she wants — that's why she opened it. Closes app.

**Karin (neue Ideen):** Sees "Aus deiner Sammlung" — these are her own recipes. She wanted new ideas. Page confuses discovery with rediscovery.

### Minor Observations

- `saveError` shows raw JSON to users
- Amber focus ring on inputs consumes scarce ≤10% amber budget on non-hero elements
- No Enter-to-submit hint
- Page title "KI-Vorschläge" names the mechanism; consider "Was kochen?" or "Inspiration"

---

## `/de/settings` — Einstellungen

### Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of System Status | 3 | Inline saving/error states exist; no global confirmation toast |
| 2 | Match System / Real World | 4 | Plain German throughout; natural family metaphors |
| 3 | User Control and Freedom | 2 | Remove-member and cancel-invite lack confirmation; no undo |
| 4 | Consistency and Standards | 2 | Editable-text-as-button non-standard; sent vs. received invites placed asymmetrically |
| 5 | Error Prevention | 1 | `removeMember()` — one tap removes family member silently |
| 6 | Recognition Rather Than Recall | 1 | Editable fields look identical to static text on mobile — invisible |
| 7 | Flexibility and Efficiency | 3 | Blur-to-save + Enter/Escape is the correct model; just invisible |
| 8 | Aesthetic and Minimalist Design | 3 | `max-w-lg` container and stone palette are calm and correct |
| 9 | Error Recovery | 2 | `removeMember` (L268) doesn't catch errors — stale UI on failure |
| 10 | Help and Documentation | 3 | Section headings clear; help icon present |
| **Total** | | **24/40** | **Needs affordance work** |

### Anti-Patterns Verdict

**No hard slop.** Quiet and structurally clean. Problems are in affordances and IA, not aesthetics.

### What's Working

1. Blur-to-save + Enter/Escape — correct interaction model, just invisible.
2. Pending invitation card uses amber correctly as an exception color.
3. `max-w-lg` container keeps the page narrow, readable, notebook-like.

### Priority Issues

**[P1] Editable fields invisible as editable on mobile**
L79, L101, L160. Name, email, family name are `<button>` styled as plain text. `cursor-text` only helps desktop; zero affordance on mobile (primary platform).
*Fix:* Add a pencil icon right-aligned inline (16px, stone-300 → stone-600 on hover). Or: render values as subtly bordered chips (`border border-stone-200 rounded-md px-2 py-0.5`).
*→ `$impeccable clarify settings-edit-affordances`*

**[P2] Removing a family member has no confirmation**
L369-376. One tap removes a family member. `removeMember` (L268) doesn't catch errors.
*Fix:* Inline confirm: tap "Entfernen" → "Sicher? Ja / Nein" inline (no modal). Add `.catch()`.
*→ `$impeccable harden settings-destructive-actions`*

**[P3] Sent + received invitations spatially separated**
Received (amber card, L314-341) above Family card. Sent (L410-431) inside it. Related concepts, unrelated positions.
*Fix:* One "Einladungen" subsection inside Family card with "Gesendet" + "Erhalten" sub-rows.
*→ `$impeccable layout settings-invitations`*

**[P4] CategorySortOrder: three affordances per row**
Drag handle + up/down chevrons + accordion = three mental models per row.
*Fix:* Pointer devices → drag only. Touch → up/down chevrons only. Accordion on tap regardless.
*→ `$impeccable distill settings-category-sort`*

**[P5] H1 inconsistent across all pages**
Settings `text-2xl font-bold`, Suggestions `text-xl font-semibold`, Recipes `text-xl font-bold tracking-tight`.
*Fix:* One class everywhere: `text-2xl font-semibold` + Tenor Sans.
*→ `$impeccable typeset` (all pages)*

### Persona Red Flags

**Florian (Einstellungen ändern):** Taps his name to edit on mobile. Nothing happens — no hover state on touch. Tries again. Assumes not editable.

**Karin (Einladungen):** Invites someone. Sent invite appears inside Family card at the bottom. Pending received invite appears above it in a separate card. Can't tell what's what — two surfaces for the same concept.

### Minor Observations

- Logout and FAQ appear as equal-weight footer links despite very different semantics
- Avatar circle reuses amber-100/amber-800 — one more amber surface, budget tightening
- `removeMember` (L268) has no `.catch()` — silent stale state on failure
- Cancel invite (L421) also has no confirmation
- "Familie" card mixes four heterogeneous concerns

---

## `/de/calendar` — Wochenplan (benchmark)

**Score: 30/40** — recently redesigned, strongest page.

| # | Heuristic | Score | Note |
|---|-----------|-------|------|
| 1 | System Status | 3 | Optimistic add/remove; no undo toast |
| 2 | Real World | 4 | Day/date/meal-type labels are natural |
| 3 | User Control | 3 | Remove works; no undo |
| 4 | Consistency | 4 | Matches DESIGN.md MealSlot spec |
| 5 | Error Prevention | 3 | Low-stakes actions, appropriate |
| 6 | Recognition | 4 | Empty `+`, filled = title — unambiguous |
| 7 | Efficiency | 3 | Direct tap-to-add |
| 8 | Minimalism | 4 | Clean grid, nothing unnecessary |
| 9 | Error Recovery | 2 | No undo if wrong recipe placed |
| 10 | Help | 3 | PageHelp present |
| **Total** | | **33/40** | **Good** |

Remaining gap: no sticky "Heute" during scroll; no recipe image thumbnails in slots; no "Zuletzt verwendet" shortcut in picker.

---

## Recommended Action Order

1. `$impeccable typeset` — H1 consistency, all pages. Quickest cross-cutting win.
2. `$impeccable harden shopping delete-actions` — P0 safety issue for primary use case.
3. `$impeccable clarify settings-edit-affordances` — P0 discoverability on primary platform.
4. `$impeccable distill recipes filter-system` — Biggest first-impression fix.
5. `$impeccable shape suggestions-page` — Rethink page structure fundamentally.
6. `$impeccable distill shopping add-form` + `shopping generation-controls` — Unblock the list.
7. `$impeccable delight shopping completion-state` — Emotional payoff.
8. `$impeccable polish` — Final pass after above.
