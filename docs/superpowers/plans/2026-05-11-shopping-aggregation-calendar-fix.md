# Shopping List Aggregation & Calendar Remove Fix — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix calendar remove button invisible on mobile, replace unreliable AI math with deterministic unit conversion + aggregation, and add tests to verify the pipeline.

**Architecture:** Two-phase shopping pipeline — AI handles name/synonym normalization + category assignment only; a new pure `convertAndAggregate` function handles unit conversion and summation in code. Calendar fix is one CSS class change.

**Tech Stack:** Next.js 16 App Router, TypeScript, Tailwind CSS, Vitest, Anthropic Claude Haiku

---

## File Map

| File | Action | Purpose |
|------|--------|---------|
| `src/components/MealSlot.tsx` | Modify | Fix remove button visibility on mobile |
| `src/lib/shopping.ts` | Modify | Add `RawItem` type + `convertAndAggregate`; update `generateItemsForList` to two-phase flow |
| `src/lib/ai.ts` | Modify | Add `NormalizedIngredient` type + `normalizeIngredientNames`; keep `aggregateShoppingIngredients` (still imported by test mocks) |
| `__tests__/lib/shopping-aggregation.test.ts` | Create | Pure unit tests for `convertAndAggregate` (8 scenarios) |
| `__tests__/lib/shopping-generation.test.ts` | Create | Pipeline tests for `generateItemsForList` with mocked AI + Prisma (5 scenarios) |

---

### Task 1: Fix calendar remove button on mobile

**Files:**
- Modify: `src/components/MealSlot.tsx:37`

- [ ] **Step 1: Change the remove button CSS classes**

In `src/components/MealSlot.tsx`, the remove button at line 37 reads:

```tsx
className="opacity-0 group-hover:opacity-100 text-stone-300 hover:text-stone-600 transition-all"
```

Change to:

```tsx
className="opacity-100 md:opacity-0 md:group-hover:opacity-100 text-stone-300 hover:text-stone-600 transition-all"
```

- [ ] **Step 2: TypeScript check**

```bash
npx tsc --noEmit
```

Expected: no output (zero errors).

- [ ] **Step 3: Commit**

```bash
git add src/components/MealSlot.tsx
git commit -m "fix: show meal remove button on mobile (hover-only above md)"
```

---

### Task 2: `convertAndAggregate` — pure unit tests then implementation

**Files:**
- Create: `__tests__/lib/shopping-aggregation.test.ts`
- Modify: `src/lib/shopping.ts`

- [ ] **Step 1: Write failing tests**

Create `__tests__/lib/shopping-aggregation.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { convertAndAggregate } from "@/lib/shopping";

describe("convertAndAggregate", () => {
  it("sums same unit: 100g + 500g = 600g", () => {
    const result = convertAndAggregate([
      { name: "Mehl", amount: 100, unit: "g", category: "Nudeln, Reis & Getreide" },
      { name: "Mehl", amount: 500, unit: "g", category: "Nudeln, Reis & Getreide" },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: "Mehl", amount: 600, unit: "g" });
  });

  it("cross-unit weight: 100g + 0.5kg = 600g (stays g, below 1000g threshold)", () => {
    const result = convertAndAggregate([
      { name: "Mehl", amount: 100, unit: "g", category: "Nudeln, Reis & Getreide" },
      { name: "Mehl", amount: 0.5, unit: "kg", category: "Nudeln, Reis & Getreide" },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: "Mehl", amount: 600, unit: "g" });
  });

  it("cross-unit volume: 200ml + 1l = 1.2l (upgrades to l)", () => {
    const result = convertAndAggregate([
      { name: "Milch", amount: 200, unit: "ml", category: "Milchprodukte & Eier" },
      { name: "Milch", amount: 1, unit: "l", category: "Milchprodukte & Eier" },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: "Milch", amount: 1.2, unit: "l" });
  });

  it("weight threshold: 999g stays g, 1000g upgrades to 1kg, 1001g to 1.001kg", () => {
    const r999 = convertAndAggregate([{ name: "X", amount: 999, unit: "g", category: "S" }]);
    expect(r999[0]).toMatchObject({ amount: 999, unit: "g" });

    const r1000 = convertAndAggregate([{ name: "X", amount: 1000, unit: "g", category: "S" }]);
    expect(r1000[0]).toMatchObject({ amount: 1, unit: "kg" });

    const r1001 = convertAndAggregate([{ name: "X", amount: 1001, unit: "g", category: "S" }]);
    expect(r1001[0]).toMatchObject({ amount: 1.001, unit: "kg" });
  });

  it("sums discrete: 3 stueck + 2 stueck = 5 stueck", () => {
    const result = convertAndAggregate([
      { name: "Tomate", amount: 3, unit: "stueck", category: "Obst & Gemüse" },
      { name: "Tomate", amount: 2, unit: "stueck", category: "Obst & Gemüse" },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: "Tomate", amount: 5, unit: "stueck" });
  });

  it("incompatible families: 200g and 3 stueck of same name → two rows", () => {
    const result = convertAndAggregate([
      { name: "Mehl", amount: 200, unit: "g", category: "Nudeln, Reis & Getreide" },
      { name: "Mehl", amount: 3, unit: "stueck", category: "Nudeln, Reis & Getreide" },
    ]);
    expect(result).toHaveLength(2);
  });

  it("unknown unit falls back to stueck — item NOT dropped", () => {
    const result = convertAndAggregate([
      { name: "Sahne", amount: 1, unit: "Packung", category: "Milchprodukte & Eier" },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: "Sahne", amount: 1, unit: "stueck" });
  });

  it("returns empty array for empty input", () => {
    expect(convertAndAggregate([])).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run to verify they fail**

```bash
npm test -- __tests__/lib/shopping-aggregation.test.ts
```

Expected: FAIL — "convertAndAggregate is not exported from '@/lib/shopping'".

- [ ] **Step 3: Add `RawItem` type and helpers to `shopping.ts`**

In `src/lib/shopping.ts`, add after the `isValidUnit` line (after line 28):

```ts
export type RawItem = {
  name: string;
  amount: number;
  unit: string;
  category: string;
};

type UnitFamily = "weight" | "volume" | "discrete";

function getFamily(unit: ValidUnit): UnitFamily {
  if (unit === "g" || unit === "kg") return "weight";
  if (unit === "ml" || unit === "l") return "volume";
  return "discrete";
}

function toBase(amount: number, unit: ValidUnit): number {
  if (unit === "kg") return amount * 1000;
  if (unit === "l") return amount * 1000;
  return amount;
}

function fromBase(
  amount: number,
  family: UnitFamily,
  discreteUnit: ValidUnit
): { amount: number; unit: ValidUnit } {
  if (family === "weight") {
    return amount >= 1000
      ? { amount: amount / 1000, unit: "kg" }
      : { amount, unit: "g" };
  }
  if (family === "volume") {
    return amount >= 1000
      ? { amount: amount / 1000, unit: "l" }
      : { amount, unit: "ml" };
  }
  return { amount, unit: discreteUnit };
}

export function convertAndAggregate(
  items: RawItem[]
): Array<{ name: string; amount: number; unit: ValidUnit; category: string }> {
  type Entry = {
    baseAmount: number;
    family: UnitFamily;
    discreteUnit: ValidUnit;
    category: string;
    name: string;
  };
  const map = new Map<string, Entry>();

  for (const item of items) {
    const unit: ValidUnit = isValidUnit(item.unit) ? item.unit : "stueck";
    const family = getFamily(unit);
    // Weight and volume group by family (enables cross-unit merging);
    // discrete groups by specific unit so el and tl stay separate.
    const key =
      family === "discrete"
        ? `${item.name}::${unit}`
        : `${item.name}::${family}`;
    const base = toBase(item.amount, unit);
    const existing = map.get(key);
    if (existing) {
      existing.baseAmount += base;
    } else {
      map.set(key, {
        baseAmount: base,
        family,
        discreteUnit: unit,
        category: item.category,
        name: item.name,
      });
    }
  }

  return [...map.values()].map(({ baseAmount, family, discreteUnit, category, name }) => {
    const { amount, unit } = fromBase(baseAmount, family, discreteUnit);
    return { name, amount, unit, category };
  });
}
```

- [ ] **Step 4: Run tests**

```bash
npm test -- __tests__/lib/shopping-aggregation.test.ts
```

Expected: 8/8 PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/shopping.ts __tests__/lib/shopping-aggregation.test.ts
git commit -m "feat: add convertAndAggregate with deterministic unit conversion"
```

---

### Task 3: Add `normalizeIngredientNames` to `ai.ts`

**Files:**
- Modify: `src/lib/ai.ts`

- [ ] **Step 1: Add type and function after the existing `aggregateShoppingIngredients` (after line 238)**

```ts
export type NormalizedIngredient = {
  original: string;
  canonical: string;
  category: string;
};

export async function normalizeIngredientNames(
  names: string[],
  language: string
): Promise<NormalizedIngredient[]> {
  if (names.length === 0) return [];

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 2000,
    messages: [
      {
        role: "user",
        content: `Du bist ein Einkaufslisten-Assistent. Normalisiere diese Zutatennamen.

Regeln:
- Singular statt Plural: "Tomaten" → "Tomate", "Zwiebeln" → "Zwiebel", "Eier" → "Ei"
- Synonyme zusammenfassen: "Knoblauchzehe" → "Knoblauch", "Frühlingszwiebel" bleibt unverändert
- ${language === "de" ? "Deutsche" : "English"} Bezeichnungen verwenden
- Weise jede Zutat einer Kategorie zu (NUR diese verwenden): ${CATEGORY_LIST}

Zutaten:
${names.map((n, i) => `${i + 1}. ${n}`).join("\n")}

Antworte NUR mit einem JSON-Array (kein Markdown, keine Erklärung):
[{"original": "Tomaten", "canonical": "Tomate", "category": "Obst & Gemüse"}]`,
      },
    ],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const cleaned = stripMarkdownCodeBlock(text);
  const parsed: unknown = JSON.parse(cleaned);
  if (!Array.isArray(parsed)) throw new Error("Invalid AI response: not an array");

  return (parsed as Record<string, unknown>[]).map((item) => ({
    original: typeof item.original === "string" ? item.original : "",
    canonical:
      typeof item.canonical === "string"
        ? item.canonical
        : typeof item.original === "string"
        ? item.original
        : "",
    category:
      typeof item.category === "string" &&
      (INGREDIENT_CATEGORIES as readonly string[]).includes(item.category)
        ? item.category
        : "Sonstiges",
  }));
}
```

**Do NOT remove `aggregateShoppingIngredients`** — it is still referenced in the mock setup of `__tests__/api/shopping.integration.test.ts`. Removing it would break that import, even though it is no longer called in production.

- [ ] **Step 2: TypeScript check**

```bash
npx tsc --noEmit
```

Expected: no output.

- [ ] **Step 3: Commit**

```bash
git add src/lib/ai.ts
git commit -m "feat: add normalizeIngredientNames (name normalization + category, no math)"
```

---

### Task 4: Wire up two-phase pipeline in `generateItemsForList`

**Files:**
- Modify: `src/lib/shopping.ts:30–82`

- [ ] **Step 1: Replace `generateItemsForList`**

In `src/lib/shopping.ts`, replace the entire `generateItemsForList` function (everything from `export async function generateItemsForList` to the closing `}`) with:

```ts
export async function generateItemsForList(
  familyId: string,
  listId: string,
  startDate: Date,
  endDate: Date,
  language: string
): Promise<void> {
  // Dynamic import: ai.ts instantiates Anthropic at module scope which conflicts with jsdom unit tests.
  const { normalizeIngredientNames } = await import("./ai");

  const endOfDay = new Date(endDate);
  endOfDay.setUTCHours(23, 59, 59, 999);

  const meals = await prisma.mealPlan.findMany({
    where: { familyId, date: { gte: startDate, lte: endOfDay } },
    include: {
      recipe: { include: { ingredients: { include: { ingredient: true } } } },
    },
  });

  if (meals.length === 0) return;

  const rawIngredients = meals.flatMap((meal) =>
    meal.recipe.ingredients.map((ri) => ({
      name: ri.ingredient.name,
      amount: Number(ri.amount) * (meal.servings / Math.max(meal.recipe.servings, 1)),
      unit: ri.unit as string,
    }))
  );

  if (rawIngredients.length === 0) return;

  // Phase 1: AI normalizes names (singular/plural, synonyms) and assigns categories
  const uniqueNames = [...new Set(rawIngredients.map((i) => i.name))];
  const normalized = await normalizeIngredientNames(uniqueNames, language);

  const nameMap = new Map(normalized.map((n) => [n.original, n]));

  const mappedItems: RawItem[] = rawIngredients.map((ri) => {
    const norm = nameMap.get(ri.name);
    return {
      name: norm?.canonical ?? ri.name,
      amount: ri.amount,
      unit: ri.unit,
      category: norm?.category ?? "Sonstiges",
    };
  });

  // Phase 2: Deterministic unit conversion + aggregation
  const aggregated = convertAndAggregate(mappedItems);

  for (const item of aggregated) {
    const ingredient = await prisma.ingredient.upsert({
      where: { name: item.name },
      update: { category: item.category },
      create: { name: item.name, category: item.category },
    });
    await prisma.shoppingItem.create({
      data: {
        shoppingListId: listId,
        ingredientId: ingredient.id,
        amount: item.amount,
        unit: item.unit,
        isManual: false,
      },
    });
  }
}
```

- [ ] **Step 2: TypeScript check**

```bash
npx tsc --noEmit
```

Expected: no output.

- [ ] **Step 3: Run existing unit tests**

```bash
npm test -- __tests__/lib/shopping.test.ts __tests__/lib/shopping-aggregation.test.ts
```

Expected: all PASS.

- [ ] **Step 4: Commit**

```bash
git add src/lib/shopping.ts
git commit -m "feat: replace AI math with two-phase pipeline (normalizeNames + convertAndAggregate)"
```

---

### Task 5: Pipeline tests for `generateItemsForList`

**Files:**
- Create: `__tests__/lib/shopping-generation.test.ts`

- [ ] **Step 1: Write the tests**

Create `__tests__/lib/shopping-generation.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    mealPlan: { findMany: vi.fn() },
    ingredient: { upsert: vi.fn() },
    shoppingItem: { create: vi.fn() },
  },
}));

vi.mock("@/lib/ai", () => ({
  normalizeIngredientNames: vi.fn(),
  aggregateShoppingIngredients: vi.fn(),
}));

import { generateItemsForList } from "@/lib/shopping";
import { prisma } from "@/lib/prisma";
import { normalizeIngredientNames } from "@/lib/ai";

const START = new Date("2025-01-01");
const END = new Date("2025-01-07");
const LIST_ID = "list-1";
const FAMILY_ID = "family-1";

function makeMeal(
  ingredientName: string,
  amount: number,
  unit: string,
  recipeServings = 1,
  mealServings = 1
) {
  return {
    servings: mealServings,
    recipe: {
      servings: recipeServings,
      title: "Rezept",
      ingredients: [
        {
          amount,
          unit,
          ingredient: { id: "ing-1", name: ingredientName, category: "Sonstiges" },
        },
      ],
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prisma.ingredient.upsert).mockResolvedValue({
    id: "ing-1",
    name: "x",
    category: "Sonstiges",
  } as any);
  vi.mocked(prisma.shoppingItem.create).mockResolvedValue({} as any);
});

describe("generateItemsForList", () => {
  it("scales by servings: 200g Mehl for 4 servings, planned for 2 → 100g stored", async () => {
    vi.mocked(prisma.mealPlan.findMany).mockResolvedValue([
      makeMeal("Mehl", 200, "g", 4, 2),
    ] as any);
    vi.mocked(normalizeIngredientNames).mockResolvedValue([
      { original: "Mehl", canonical: "Mehl", category: "Nudeln, Reis & Getreide" },
    ]);

    await generateItemsForList(FAMILY_ID, LIST_ID, START, END, "de");

    expect(prisma.shoppingItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ amount: 100, unit: "g" }),
      })
    );
  });

  it("AI synonym merge: Knoblauchzehe + Knoblauch → 1 row, 5 stueck", async () => {
    vi.mocked(prisma.mealPlan.findMany).mockResolvedValue([
      makeMeal("Knoblauchzehe", 3, "stueck"),
      makeMeal("Knoblauch", 2, "stueck"),
    ] as any);
    vi.mocked(normalizeIngredientNames).mockResolvedValue([
      { original: "Knoblauchzehe", canonical: "Knoblauch", category: "Gewürze & Kräuter" },
      { original: "Knoblauch", canonical: "Knoblauch", category: "Gewürze & Kräuter" },
    ]);

    await generateItemsForList(FAMILY_ID, LIST_ID, START, END, "de");

    expect(prisma.shoppingItem.create).toHaveBeenCalledTimes(1);
    expect(prisma.shoppingItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ amount: 5, unit: "stueck" }),
      })
    );
  });

  it("singular/plural: Tomaten + Tomate → 1 row, 5 stueck Tomate", async () => {
    vi.mocked(prisma.mealPlan.findMany).mockResolvedValue([
      makeMeal("Tomaten", 3, "stueck"),
      makeMeal("Tomate", 2, "stueck"),
    ] as any);
    vi.mocked(normalizeIngredientNames).mockResolvedValue([
      { original: "Tomaten", canonical: "Tomate", category: "Obst & Gemüse" },
      { original: "Tomate", canonical: "Tomate", category: "Obst & Gemüse" },
    ]);

    await generateItemsForList(FAMILY_ID, LIST_ID, START, END, "de");

    expect(prisma.shoppingItem.create).toHaveBeenCalledTimes(1);
    expect(prisma.shoppingItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ amount: 5, unit: "stueck" }),
      })
    );
  });

  it("no meals in range → AI never called, no items created", async () => {
    vi.mocked(prisma.mealPlan.findMany).mockResolvedValue([]);

    await generateItemsForList(FAMILY_ID, LIST_ID, START, END, "de");

    expect(normalizeIngredientNames).not.toHaveBeenCalled();
    expect(prisma.shoppingItem.create).not.toHaveBeenCalled();
  });

  it("unknown unit in raw ingredients → stored as stueck, item NOT dropped", async () => {
    vi.mocked(prisma.mealPlan.findMany).mockResolvedValue([
      makeMeal("Sahne", 1, "Becher"),
    ] as any);
    vi.mocked(normalizeIngredientNames).mockResolvedValue([
      { original: "Sahne", canonical: "Sahne", category: "Milchprodukte & Eier" },
    ]);

    await generateItemsForList(FAMILY_ID, LIST_ID, START, END, "de");

    expect(prisma.shoppingItem.create).toHaveBeenCalledTimes(1);
    expect(prisma.shoppingItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ unit: "stueck" }),
      })
    );
  });
});
```

- [ ] **Step 2: Run tests**

```bash
npm test -- __tests__/lib/shopping-generation.test.ts
```

Expected: 5/5 PASS.

- [ ] **Step 3: Commit**

```bash
git add __tests__/lib/shopping-generation.test.ts
git commit -m "test: add generateItemsForList pipeline tests (scaling, synonyms, unknown unit)"
```

---

### Task 6: Full regression + push

- [ ] **Step 1: Run full regression suite**

```bash
npm run test:regression
```

Expected: all unit, integration, and E2E tests pass.

- [ ] **Step 2: Push**

```bash
git push
```
