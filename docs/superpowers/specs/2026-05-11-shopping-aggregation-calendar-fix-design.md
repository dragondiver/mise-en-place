# Shopping List Aggregation & Calendar Remove Fix — Design

**Goal:** Fix three bugs: (1) calendar remove button invisible on mobile, (2) shopping list items not aggregated/units not converted, (3) add unit tests for shopping calculation so the AI prompt can be iterated on.

**Architecture:** Two-phase shopping pipeline — AI handles name/synonym normalization + category assignment only; deterministic code handles unit conversion and summation. Calendar fix is a single CSS change.

**Tech Stack:** Next.js 16 App Router, TypeScript, Prisma, Tailwind CSS, Vitest, Anthropic Claude

---

## Bug 1: Calendar remove button — mobile

**Root cause:** `MealSlot.tsx` uses `opacity-0 group-hover:opacity-100` for the × button. CSS `:hover` is never triggered by touch events on iOS/Android, making the button permanently invisible on mobile.

**Fix:** `opacity-100 md:opacity-0 md:group-hover:opacity-100` — always visible on mobile, hover-reveal on ≥md breakpoint.

**File:** `src/components/MealSlot.tsx` — one class change on the remove button.

---

## Bug 2 & 3: Shopping list — two-phase pipeline + tests

### Current flow (broken)

```
meals → scale by servings → AI aggregateShoppingIngredients → filter valid units → DB
```

Problems:
- AI does unreliable math (100g + 0.5kg may not yield 600g)
- `filter(isValidUnit)` silently drops items with unexpected units
- Singular/plural not normalized (Tomate ≠ Tomaten → stored as two rows)

### New flow

```
meals → scale by servings → AI normalizeNames → code convertAndAggregate → DB
```

**Phase 1 — AI (name normalization + category):**

New function `normalizeIngredientNames(items, language)` in `ai.ts`. Receives raw ingredient list with names only (amounts/units stripped for the prompt). Returns a mapping `{ original: string, canonical: string, category: string }[]`.

Prompt instructions:
- Normalize singular/plural to singular: "Tomaten" → "Tomate", "Zwiebeln" → "Zwiebel"
- Merge synonyms: "Knoblauchzehe" → "Knoblauch", "Frühlingszwiebel" → "Frühlingszwiebel" (no change)
- Assign category from the fixed list
- Keep amounts/units untouched — do NOT do any math

**Phase 2 — Code aggregation:**

New pure function `convertAndAggregate(items: RawItem[]): AggregatedItem[]` in `shopping.ts`.

Unit families and conversions:

| Family | Units | Base unit | Upgrade threshold |
|--------|-------|-----------|-------------------|
| Weight | `g`, `kg` | `g` | ≥ 1000g → `kg` |
| Volume | `ml`, `l` | `ml` | ≥ 1000ml → `l` |
| Discrete | `stueck`, `el`, `tl`, `prise`, `bund`, `dose`, `packung` | — (sum only) | none |

Conversion factors: 1kg = 1000g, 1l = 1000ml.

Unknown unit → fall back to `stueck` (never drop).

Grouping key: `canonicalName + unitFamily`. Items with the same canonical name but incompatible unit families (e.g. `g` + `stueck`) remain as separate rows.

Display conversion: after summing in base units, convert back — only upgrade if result ≥ threshold. 999g stays 999g. 1000g → 1kg. 1200ml → 1.2l.

### Test scenarios — `convertAndAggregate` (pure unit tests, no mocks)

1. Same unit: `100g + 500g = 600g`
2. Cross-unit weight: `100g + 0.5kg = 600g` (stays in g, below threshold)
3. Cross-unit volume: `200ml + 1l = 1.2l` (upgrades to l)
4. Threshold edge: `999g → 999g`, `1000g → 1kg`, `1001g → 1.001kg`
5. Discrete same: `3 stueck + 2 stueck = 5 stueck`
6. Singular/plural + stueck: `3 stueck "Tomate" + 2 stueck "Tomate" = 5 stueck "Tomate"` (name already normalized by AI phase, so this is just `5 stueck`)
7. Incompatible families: `200g` + `3 stueck` of same ingredient → two separate rows
8. Unknown unit → stored as `stueck`, not dropped

### Test scenarios — `generateItemsForList` (mocked AI + Prisma)

9. Servings scaling: recipe has 200g Mehl for 4 servings, meal planned for 2 → 100g sent to AI
10. AI synonym merge: AI maps "Knoblauchzehe" + "Knoblauch" → canonical "Knoblauch" → code sums amounts
11. Singular/plural: AI maps "Tomaten" → "Tomate", 3 stueck + 2 stueck → 5 stueck "Tomate"
12. No meals in date range → AI never called, 0 items created
13. AI returns unknown unit → item stored as stueck, not dropped

### File map

| File | Action | Purpose |
|------|--------|---------|
| `src/components/MealSlot.tsx` | Modify | Fix remove button visibility on mobile |
| `src/lib/shopping.ts` | Modify | Add `convertAndAggregate`, update `generateItemsForList` to use two-phase flow |
| `src/lib/ai.ts` | Modify | Replace `aggregateShoppingIngredients` with `normalizeIngredientNames`; keep old export as alias for PATCH/refresh compatibility |
| `__tests__/lib/shopping-aggregation.test.ts` | Create | Pure unit tests for `convertAndAggregate` (scenarios 1–8) |
| `__tests__/lib/shopping-generation.test.ts` | Create | Integration-style tests for `generateItemsForList` with mocked AI + Prisma (scenarios 9–13) |
