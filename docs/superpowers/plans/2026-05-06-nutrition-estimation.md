# Nährwert-Schätzung Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** AI-geschätzte Nährwerte (7 Werte, EU-Standard) pro Portion für jedes Rezept — automatisch beim Erstellen/Bearbeiten berechnet, Backfill für Bestandsrezepte, Auto-Tag `proteinreich` bei > 25 g Protein.

**Architecture:** Sieben nullable `Decimal?`-Spalten direkt auf `Recipe`. `estimateNutrition()` in `ai.ts` ruft `claude-sonnet-4-6` auf (silent fail → null). `syncProteinreichTag()` in eigenem Helper setzt/entfernt den Tag idempotent in einer Transaktion. Nutrition wird nach dem Haupt-Transaction-Block berechnet und in einer zweiten Transaktion gespeichert.

**Tech Stack:** Next.js App Router, TypeScript, Prisma (PostgreSQL), Zod, Anthropic claude-sonnet-4-6, Vitest, next-intl

---

## File Map

| Datei | Aktion | Zweck |
|---|---|---|
| `prisma/schema.prisma` | Modify | 7 Decimal?-Spalten auf Recipe |
| `src/lib/ai.ts` | Modify | `estimateNutrition()` + `NutritionEstimate` type |
| `src/lib/nutrition-helpers.ts` | Create | `syncProteinreichTag()` helper |
| `src/app/api/recipes/route.ts` | Modify | POST: Nutrition nach Insert berechnen |
| `src/app/api/recipes/[id]/route.ts` | Modify | PUT: Nutrition bei Zutaten-/Servings-Änderung neu berechnen |
| `messages/de.json` | Modify | Deutsche Übersetzungskeys für Nährwerte |
| `messages/en.json` | Modify | Englische Übersetzungskeys |
| `src/app/[locale]/page.tsx` | Modify | Recipe-Typ um Nutritionsfelder erweitern |
| `src/components/RecipeRow.tsx` | Modify | Nutrition-Pill (kcal · Protein) |
| `src/app/[locale]/recipes/[id]/page.tsx` | Modify | Nährwert-Block vor Zutaten |
| `scripts/backfill-nutrition.ts` | Create | Einmal-Script für Bestandsrezepte |
| `__tests__/lib/ai.nutrition.test.ts` | Create | Unit-Tests für estimateNutrition |
| `__tests__/lib/nutrition-helpers.test.ts` | Create | Unit-Tests für syncProteinreichTag |

---

### Task 1: Prisma — 7 Nutrition-Spalten auf Recipe

**Files:**
- Modify: `prisma/schema.prisma`

- [ ] **Step 1: Spalten zum Recipe-Modell hinzufügen**

In `prisma/schema.prisma` das `Recipe`-Modell suchen (beginnt mit `model Recipe {`) und die 7 Spalten nach `language` einfügen:

```prisma
  caloriesPerServing     Decimal?
  proteinPerServing      Decimal?
  fatPerServing          Decimal?
  saturatedFatPerServing Decimal?
  carbsPerServing        Decimal?
  sugarPerServing        Decimal?
  fiberPerServing        Decimal?
```

- [ ] **Step 2: Migration ausführen**

```bash
cd /Users/florian/Development/railway
npx prisma migrate dev --name add_nutrition_fields
```

Expected: `Your database is now in sync with your schema.`

- [ ] **Step 3: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 4: Commit**

```bash
git add prisma/
git commit -m "feat: add nutrition fields to Recipe model"
```

---

### Task 2: `estimateNutrition()` in `src/lib/ai.ts` + Unit-Tests

**Files:**
- Modify: `src/lib/ai.ts`
- Create: `__tests__/lib/ai.nutrition.test.ts`

- [ ] **Step 1: Failing Unit-Tests schreiben**

Datei erstellen: `__tests__/lib/ai.nutrition.test.ts`

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockCreate } = vi.hoisted(() => ({ mockCreate: vi.fn() }));

vi.mock("@anthropic-ai/sdk", () => {
  function Anthropic() {
    return { messages: { create: mockCreate } };
  }
  return { default: Anthropic };
});

import { estimateNutrition } from "@/lib/ai";

describe("estimateNutrition", () => {
  beforeEach(() => vi.clearAllMocks());

  const ingredients = [
    { name: "Hähnchenbrust", amount: 200, unit: "g" },
    { name: "Reis", amount: 100, unit: "g" },
  ];

  it("returns parsed nutrition values from AI response", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            caloriesPerServing: 432.0,
            proteinPerServing: 31.5,
            fatPerServing: 8.2,
            saturatedFatPerServing: 2.1,
            carbsPerServing: 55.0,
            sugarPerServing: 1.0,
            fiberPerServing: 1.5,
          }),
        },
      ],
    });

    const result = await estimateNutrition(ingredients, 2);

    expect(result).not.toBeNull();
    expect(result!.caloriesPerServing).toBe(432);
    expect(result!.proteinPerServing).toBe(31.5);
    expect(result!.fatPerServing).toBe(8.2);
    expect(result!.saturatedFatPerServing).toBe(2.1);
    expect(result!.carbsPerServing).toBe(55);
    expect(result!.sugarPerServing).toBe(1);
    expect(result!.fiberPerServing).toBe(1.5);
  });

  it("strips markdown code block from AI response", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: "```json\n" + JSON.stringify({
            caloriesPerServing: 300,
            proteinPerServing: 20,
            fatPerServing: 10,
            saturatedFatPerServing: 3,
            carbsPerServing: 30,
            sugarPerServing: 5,
            fiberPerServing: 2,
          }) + "\n```",
        },
      ],
    });

    const result = await estimateNutrition(ingredients, 4);
    expect(result).not.toBeNull();
    expect(result!.caloriesPerServing).toBe(300);
  });

  it("returns null when AI response is not valid JSON", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "Entschuldigung, ich kann das nicht schätzen." }],
    });

    const result = await estimateNutrition(ingredients, 4);
    expect(result).toBeNull();
  });

  it("returns null when AI call throws", async () => {
    mockCreate.mockRejectedValueOnce(new Error("API error"));

    const result = await estimateNutrition(ingredients, 4);
    expect(result).toBeNull();
  });

  it("rounds values to one decimal place", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            caloriesPerServing: 432.456,
            proteinPerServing: 31.555,
            fatPerServing: 8.234,
            saturatedFatPerServing: 2.111,
            carbsPerServing: 55.009,
            sugarPerServing: 1.049,
            fiberPerServing: 1.550,
          }),
        },
      ],
    });

    const result = await estimateNutrition(ingredients, 2);
    expect(result!.caloriesPerServing).toBe(432.5);
    expect(result!.proteinPerServing).toBe(31.6);
  });
});
```

- [ ] **Step 2: Tests ausführen (müssen FAIL sein)**

```bash
npm test -- __tests__/lib/ai.nutrition.test.ts
```

Expected: FAIL — `estimateNutrition is not a function`

- [ ] **Step 3: `estimateNutrition` zu `src/lib/ai.ts` hinzufügen**

Am Ende von `src/lib/ai.ts` (nach der `extractRecipesWithAI`-Funktion) hinzufügen:

```ts
export type NutritionEstimate = {
  caloriesPerServing: number;
  proteinPerServing: number;
  fatPerServing: number;
  saturatedFatPerServing: number;
  carbsPerServing: number;
  sugarPerServing: number;
  fiberPerServing: number;
};

function roundOne(n: number): number {
  return Math.round(n * 10) / 10;
}

export async function estimateNutrition(
  ingredients: { name: string; amount: number; unit: string }[],
  servings: number
): Promise<NutritionEstimate | null> {
  try {
    const ingredientLines = ingredients
      .map((i) => `- ${i.amount} ${i.unit} ${i.name}`)
      .join("\n");

    const response = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 400,
      messages: [
        {
          role: "user",
          content: `Schätze die Nährwerte pro Portion für dieses Rezept mit ${servings} Portionen.

Zutaten:
${ingredientLines}

Antworte NUR mit einem JSON-Objekt (kein Markdown, keine Erklärung):
{
  "caloriesPerServing": number,
  "proteinPerServing": number,
  "fatPerServing": number,
  "saturatedFatPerServing": number,
  "carbsPerServing": number,
  "sugarPerServing": number,
  "fiberPerServing": number
}

Alle Werte in kcal bzw. Gramm, auf eine Dezimalstelle gerundet.`,
        },
      ],
    });

    const text = response.content[0].type === "text" ? response.content[0].text : "";
    const cleaned = stripMarkdownCodeBlock(text);
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;

    return {
      caloriesPerServing: roundOne(typeof parsed.caloriesPerServing === "number" ? parsed.caloriesPerServing : 0),
      proteinPerServing: roundOne(typeof parsed.proteinPerServing === "number" ? parsed.proteinPerServing : 0),
      fatPerServing: roundOne(typeof parsed.fatPerServing === "number" ? parsed.fatPerServing : 0),
      saturatedFatPerServing: roundOne(typeof parsed.saturatedFatPerServing === "number" ? parsed.saturatedFatPerServing : 0),
      carbsPerServing: roundOne(typeof parsed.carbsPerServing === "number" ? parsed.carbsPerServing : 0),
      sugarPerServing: roundOne(typeof parsed.sugarPerServing === "number" ? parsed.sugarPerServing : 0),
      fiberPerServing: roundOne(typeof parsed.fiberPerServing === "number" ? parsed.fiberPerServing : 0),
    };
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: Tests ausführen (müssen PASS sein)**

```bash
npm test -- __tests__/lib/ai.nutrition.test.ts
```

Expected: 5/5 PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/ai.ts __tests__/lib/ai.nutrition.test.ts
git commit -m "feat: add estimateNutrition() to ai.ts"
```

---

### Task 3: `syncProteinreichTag()` Helper + Unit-Tests

**Files:**
- Create: `src/lib/nutrition-helpers.ts`
- Create: `__tests__/lib/nutrition-helpers.test.ts`

- [ ] **Step 1: Failing Unit-Tests schreiben**

Datei erstellen: `__tests__/lib/nutrition-helpers.test.ts`

```ts
import { describe, it, expect, vi } from "vitest";
import { syncProteinreichTag } from "@/lib/nutrition-helpers";

function makeTx(tagId = "tag-proteinreich") {
  return {
    tag: {
      upsert: vi.fn().mockResolvedValue({ id: tagId, name: "proteinreich" }),
    },
    recipeTag: {
      upsert: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
}

describe("syncProteinreichTag", () => {
  it("adds RecipeTag when protein > 25", async () => {
    const tx = makeTx();
    await syncProteinreichTag("recipe-1", 30, tx as never);

    expect(tx.tag.upsert).toHaveBeenCalledWith({
      where: { name: "proteinreich" },
      update: {},
      create: { name: "proteinreich" },
    });
    expect(tx.recipeTag.upsert).toHaveBeenCalledWith({
      where: { recipeId_tagId: { recipeId: "recipe-1", tagId: "tag-proteinreich" } },
      update: {},
      create: { recipeId: "recipe-1", tagId: "tag-proteinreich" },
    });
    expect(tx.recipeTag.deleteMany).not.toHaveBeenCalled();
  });

  it("removes RecipeTag when protein = 25 (boundary)", async () => {
    const tx = makeTx();
    await syncProteinreichTag("recipe-1", 25, tx as never);

    expect(tx.recipeTag.deleteMany).toHaveBeenCalledWith({
      where: { recipeId: "recipe-1", tagId: "tag-proteinreich" },
    });
    expect(tx.recipeTag.upsert).not.toHaveBeenCalled();
  });

  it("removes RecipeTag when protein < 25", async () => {
    const tx = makeTx();
    await syncProteinreichTag("recipe-1", 10, tx as never);

    expect(tx.recipeTag.deleteMany).toHaveBeenCalledWith({
      where: { recipeId: "recipe-1", tagId: "tag-proteinreich" },
    });
  });

  it("removes RecipeTag when protein is null", async () => {
    const tx = makeTx();
    await syncProteinreichTag("recipe-1", null, tx as never);

    expect(tx.recipeTag.deleteMany).toHaveBeenCalledWith({
      where: { recipeId: "recipe-1", tagId: "tag-proteinreich" },
    });
    expect(tx.recipeTag.upsert).not.toHaveBeenCalled();
  });

  it("is idempotent — calling twice with same input does not throw", async () => {
    const tx = makeTx();
    await syncProteinreichTag("recipe-1", 30, tx as never);
    await syncProteinreichTag("recipe-1", 30, tx as never);
    expect(tx.recipeTag.upsert).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: Tests ausführen (müssen FAIL sein)**

```bash
npm test -- __tests__/lib/nutrition-helpers.test.ts
```

Expected: FAIL — `Cannot find module '@/lib/nutrition-helpers'`

- [ ] **Step 3: `src/lib/nutrition-helpers.ts` erstellen**

```ts
import type { Prisma } from "@prisma/client";

const PROTEINREICH_TAG = "proteinreich";
const PROTEIN_THRESHOLD = 25;

export async function syncProteinreichTag(
  recipeId: string,
  proteinPerServing: number | null,
  tx: Prisma.TransactionClient
): Promise<void> {
  const tag = await tx.tag.upsert({
    where: { name: PROTEINREICH_TAG },
    update: {},
    create: { name: PROTEINREICH_TAG },
  });

  if (proteinPerServing !== null && proteinPerServing > PROTEIN_THRESHOLD) {
    await tx.recipeTag.upsert({
      where: { recipeId_tagId: { recipeId, tagId: tag.id } },
      update: {},
      create: { recipeId, tagId: tag.id },
    });
  } else {
    await tx.recipeTag.deleteMany({
      where: { recipeId, tagId: tag.id },
    });
  }
}
```

- [ ] **Step 4: Tests ausführen (müssen PASS sein)**

```bash
npm test -- __tests__/lib/nutrition-helpers.test.ts
```

Expected: 5/5 PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/nutrition-helpers.ts __tests__/lib/nutrition-helpers.test.ts
git commit -m "feat: add syncProteinreichTag helper"
```

---

### Task 4: POST /api/recipes — Nutrition nach Insert berechnen

**Files:**
- Modify: `src/app/api/recipes/route.ts`

- [ ] **Step 1: Imports erweitern**

In `src/app/api/recipes/route.ts` die Import-Zeile am Anfang ergänzen:

```ts
import { estimateNutrition } from "@/lib/ai";
import { syncProteinreichTag } from "@/lib/nutrition-helpers";
```

- [ ] **Step 2: POST-Handler nach der Transaktion erweitern**

Im POST-Handler, nach der Zeile `return NextResponse.json(recipe, { status: 201 });`, die Rückgabe ersetzen durch den Nutrition-Block:

```ts
  // Nutrition nach dem Haupt-Insert berechnen (silent fail)
  const ingredientsForNutrition = recipe.ingredients.map((ri) => ({
    name: ri.ingredient.name,
    amount: Number(ri.amount),
    unit: ri.unit,
  }));

  const nutrition = await estimateNutrition(ingredientsForNutrition, recipe.servings);

  if (nutrition) {
    await prisma.$transaction(async (tx) => {
      await tx.recipe.update({ where: { id: recipe.id }, data: nutrition });
      await syncProteinreichTag(recipe.id, nutrition.proteinPerServing, tx);
    });
  }

  return NextResponse.json({ ...recipe, ...(nutrition ?? {}) }, { status: 201 });
```

Der vollständige POST-Handler endet damit so:

```ts
export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await request.json();
  const parsed = createRecipeSchema.safeParse(body);
  if (!parsed.success) {
    console.error("[POST /api/recipes] Validation failed:", JSON.stringify(parsed.error.flatten().fieldErrors, null, 2));
    console.error("[POST /api/recipes] Raw body:", JSON.stringify(body, null, 2));
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const { tags, ingredients, ...recipeData } = parsed.data;

  const recipe = await prisma.$transaction(async (tx) => {
    const tagRecords = [];
    for (const tagName of tags) {
      const normalizedName = tagName.trim().toLowerCase();
      const tag = await tx.tag.upsert({
        where: { name: normalizedName },
        update: {},
        create: { name: normalizedName },
      });
      tagRecords.push({ tagId: tag.id });
    }

    const ingredientRecords = [];
    for (const ing of ingredients) {
      const ingredient = await tx.ingredient.upsert({
        where: { name: ing.name },
        update: {},
        create: { name: ing.name, category: ing.category },
      });
      ingredientRecords.push({
        amount: ing.amount,
        unit: ing.unit,
        ingredientId: ingredient.id,
      });
    }

    return tx.recipe.create({
      data: {
        ...recipeData,
        instructions: recipeData.instructions as string[],
        createdById: user.id,
        familyId: user.familyId,
        tags: { create: tagRecords },
        ingredients: { create: ingredientRecords },
      },
      include: {
        tags: { include: { tag: true } },
        ingredients: { include: { ingredient: true } },
      },
    });
  });

  const ingredientsForNutrition = recipe.ingredients.map((ri) => ({
    name: ri.ingredient.name,
    amount: Number(ri.amount),
    unit: ri.unit,
  }));

  const nutrition = await estimateNutrition(ingredientsForNutrition, recipe.servings);

  if (nutrition) {
    await prisma.$transaction(async (tx) => {
      await tx.recipe.update({ where: { id: recipe.id }, data: nutrition });
      await syncProteinreichTag(recipe.id, nutrition.proteinPerServing, tx);
    });
  }

  return NextResponse.json({ ...recipe, ...(nutrition ?? {}) }, { status: 201 });
}
```

- [ ] **Step 3: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 4: Bestehende Integration-Tests laufen lassen**

Die bestehenden Tests in `__tests__/api/recipes.integration.test.ts` mocken `@/lib/ai` nicht. Da `estimateNutrition` mit einem echten AI-Call fehlschlägt (kein ANTHROPIC_API_KEY im Test-Env), gibt es null zurück — das ist der silent-fail-Pfad. Die Tests dürfen nicht brechen.

```bash
npm run test:integration -- __tests__/api/recipes.integration.test.ts
```

Expected: alle bestehenden Tests PASS (Nutrition-Felder in der Antwort sind null, was OK ist)

- [ ] **Step 5: Commit**

```bash
git add src/app/api/recipes/route.ts
git commit -m "feat: calculate nutrition after recipe creation"
```

---

### Task 5: PUT /api/recipes/[id] — Nutrition bei Änderung neu berechnen

**Files:**
- Modify: `src/app/api/recipes/[id]/route.ts`

- [ ] **Step 1: Imports erweitern**

In `src/app/api/recipes/[id]/route.ts` nach den bestehenden Imports hinzufügen:

```ts
import { estimateNutrition } from "@/lib/ai";
import { syncProteinreichTag } from "@/lib/nutrition-helpers";
```

- [ ] **Step 2: PUT-Handler nach der Transaktion erweitern**

Im PUT-Handler, direkt vor `return NextResponse.json(recipe);` einsetzen:

```ts
  // Nur neu berechnen wenn Zutaten oder Portionsgröße geändert wurden
  const needsNutritionUpdate = parsed.data.ingredients !== undefined || parsed.data.servings !== undefined;

  if (needsNutritionUpdate) {
    const ingredientsForNutrition = recipe.ingredients.map((ri) => ({
      name: ri.ingredient.name,
      amount: Number(ri.amount),
      unit: ri.unit,
    }));

    const nutrition = await estimateNutrition(ingredientsForNutrition, recipe.servings);

    if (nutrition) {
      await prisma.$transaction(async (tx) => {
        await tx.recipe.update({ where: { id }, data: nutrition });
        await syncProteinreichTag(id, nutrition.proteinPerServing, tx);
      });
      return NextResponse.json({ ...recipe, ...nutrition });
    }
  }

  return NextResponse.json(recipe);
```

- [ ] **Step 3: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 4: Commit**

```bash
git add "src/app/api/recipes/[id]/route.ts"
git commit -m "feat: recalculate nutrition on recipe update when ingredients/servings change"
```

---

### Task 6: Übersetzungskeys für Nährwerte

**Files:**
- Modify: `messages/de.json`
- Modify: `messages/en.json`

- [ ] **Step 1: Deutsche Keys in `messages/de.json` hinzufügen**

Im `"recipe"`-Objekt (nach dem letzten Eintrag, vor der schließenden `}`) einfügen:

```json
"nutritionCalories": "kcal",
"nutritionProtein": "Eiweiß",
"nutritionFat": "Fett",
"nutritionSaturatedFat": "ges. Fettsäuren",
"nutritionCarbs": "Kohlenhydrate",
"nutritionSugar": "Zucker",
"nutritionFiber": "Ballaststoffe"
```

- [ ] **Step 2: Englische Keys in `messages/en.json` hinzufügen**

Im `"recipe"`-Objekt (nach dem letzten Eintrag, vor der schließenden `}`) einfügen:

```json
"nutritionCalories": "kcal",
"nutritionProtein": "Protein",
"nutritionFat": "Fat",
"nutritionSaturatedFat": "sat. fat",
"nutritionCarbs": "Carbs",
"nutritionSugar": "Sugar",
"nutritionFiber": "Fiber"
```

- [ ] **Step 3: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 4: Commit**

```bash
git add messages/de.json messages/en.json
git commit -m "feat: add nutrition translation keys"
```

---

### Task 7: RecipeRow — Nutrition-Pill + Dashboard-Typ

**Files:**
- Modify: `src/app/[locale]/page.tsx`
- Modify: `src/components/RecipeRow.tsx`

- [ ] **Step 1: `Recipe`-Typ in `src/app/[locale]/page.tsx` erweitern**

Den `Recipe`-Typ (Zeilen 11–20) um Nutritionsfelder ergänzen:

```ts
type Recipe = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  prepTime: number | null;
  cookTime: number | null;
  tags: { tag: { name: string } }[];
  favorites: { userId: string }[];
  caloriesPerServing: string | null;
  proteinPerServing: string | null;
};
```

Hinweis: Prisma serialisiert `Decimal` als `string` in JSON, daher `string | null` (nicht `number | null`).

- [ ] **Step 2: `RecipeRow`-Typ und Pill in `src/components/RecipeRow.tsx` erweitern**

Den `Recipe`-Typ in `RecipeRow.tsx` erweitern:

```ts
type Recipe = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  prepTime: number | null;
  cookTime: number | null;
  tags: RecipeTag[];
  favorites: RecipeFavorite[];
  caloriesPerServing: string | null;
  proteinPerServing: string | null;
};
```

Dann im JSX, im `<div className="flex items-center gap-1.5 mt-0.5">` nach dem `firstTag`-Span, die Nutrition-Pill einfügen:

```tsx
{recipe.caloriesPerServing && (
  <span className="text-[10px] bg-stone-100 text-stone-500 rounded-full px-2 py-0.5 ml-auto flex-shrink-0">
    ~{Math.round(Number(recipe.caloriesPerServing))} kcal
    {recipe.proteinPerServing && ` · ${Math.round(Number(recipe.proteinPerServing))} g`}
  </span>
)}
```

- [ ] **Step 3: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 4: Commit**

```bash
git add src/app/\[locale\]/page.tsx src/components/RecipeRow.tsx
git commit -m "feat: add nutrition pill to recipe list cards"
```

---

### Task 8: Rezept-Detailseite — Nährwert-Block

**Files:**
- Modify: `src/app/[locale]/recipes/[id]/page.tsx`

- [ ] **Step 1: `RecipeDetail`-Typ um Nutritionsfelder erweitern**

Den `RecipeDetail`-Typ (oben in der Datei) um die 7 Nutritionsfelder ergänzen:

```ts
type RecipeDetail = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  servings: number;
  prepTime: number | null;
  cookTime: number | null;
  instructions: string[];
  tags: { tag: { name: string } }[];
  ingredients: {
    id: string;
    amount: string;
    unit: string;
    ingredient: { name: string };
  }[];
  favorites: { userId: string }[];
  caloriesPerServing: string | null;
  proteinPerServing: string | null;
  fatPerServing: string | null;
  saturatedFatPerServing: string | null;
  carbsPerServing: string | null;
  sugarPerServing: string | null;
  fiberPerServing: string | null;
};
```

- [ ] **Step 2: `tRecipe`-Hook hinzufügen**

In der Komponente `useTranslations` für `"recipe"` hinzufügen (falls noch nicht vorhanden — es gibt bereits `t = useTranslations("recipe")`). Dann `tUnits` prüfen — beides ist bereits vorhanden. Kein neuer Hook nötig.

- [ ] **Step 3: Nährwert-Block im JSX einfügen**

Nach dem Zeiten-Block (nach `</div>` das `flex flex-wrap gap-4 text-sm text-stone-400` umschließt, ca. Zeile 202) und vor dem Tags-Block (`<div className="flex flex-wrap gap-1">`) einfügen:

```tsx
{recipe.caloriesPerServing && (
  <div className="text-sm text-stone-500 space-y-0.5">
    <p>
      ~{Math.round(Number(recipe.caloriesPerServing))} {t("nutritionCalories")}
      {recipe.proteinPerServing && (
        <> · {Number(recipe.proteinPerServing).toFixed(1)} g {t("nutritionProtein")}</>
      )}
      {recipe.fatPerServing && (
        <> · {Number(recipe.fatPerServing).toFixed(1)} g {t("nutritionFat")}</>
      )}
      {recipe.carbsPerServing && (
        <> · {Number(recipe.carbsPerServing).toFixed(1)} g {t("nutritionCarbs")}</>
      )}
    </p>
    {(recipe.saturatedFatPerServing || recipe.sugarPerServing || recipe.fiberPerServing) && (
      <p className="text-stone-400 text-xs">
        {t("nutritionSaturatedFat")}: {Number(recipe.saturatedFatPerServing ?? 0).toFixed(1)} g
        {recipe.sugarPerServing && (
          <> · {t("nutritionSugar")}: {Number(recipe.sugarPerServing).toFixed(1)} g</>
        )}
        {recipe.fiberPerServing && (
          <> · {t("nutritionFiber")}: {Number(recipe.fiberPerServing).toFixed(1)} g</>
        )}
      </p>
    )}
  </div>
)}
```

- [ ] **Step 4: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 5: Commit**

```bash
git add "src/app/[locale]/recipes/[id]/page.tsx"
git commit -m "feat: show nutrition block on recipe detail page"
```

---

### Task 9: Backfill-Script für Bestandsrezepte

**Files:**
- Create: `scripts/backfill-nutrition.ts`

- [ ] **Step 1: Script erstellen**

Datei erstellen: `scripts/backfill-nutrition.ts`

```ts
import { PrismaClient } from "@prisma/client";
import { estimateNutrition } from "../src/lib/ai";
import { syncProteinreichTag } from "../src/lib/nutrition-helpers";

const prisma = new PrismaClient();

async function main() {
  const recipes = await prisma.recipe.findMany({
    where: { caloriesPerServing: null },
    include: {
      ingredients: { include: { ingredient: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  console.log(`${recipes.length} Rezepte ohne Nährwerte gefunden.`);

  if (recipes.length === 0) {
    console.log("Nichts zu tun.");
    return;
  }

  let success = 0;
  let failed = 0;

  for (let i = 0; i < recipes.length; i++) {
    const recipe = recipes[i];
    process.stdout.write(`[${i + 1}/${recipes.length}] ${recipe.title}… `);

    try {
      const ingredients = recipe.ingredients.map((ri) => ({
        name: ri.ingredient.name,
        amount: Number(ri.amount),
        unit: ri.unit,
      }));

      const nutrition = await estimateNutrition(ingredients, recipe.servings);

      if (!nutrition) {
        console.log("⚠ (Schätzung fehlgeschlagen, übersprungen)");
        failed++;
        continue;
      }

      await prisma.$transaction(async (tx) => {
        await tx.recipe.update({
          where: { id: recipe.id },
          data: nutrition,
        });
        await syncProteinreichTag(recipe.id, nutrition.proteinPerServing, tx);
      });

      console.log(`✓ (${Math.round(nutrition.caloriesPerServing)} kcal, ${nutrition.proteinPerServing.toFixed(1)} g Eiweiß)`);
      success++;
    } catch (err) {
      console.log(`✗ ${err instanceof Error ? err.message : String(err)}`);
      failed++;
    }

    // Rate-Limit-Schutz zwischen Calls
    if (i < recipes.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  console.log(`\nFertig. ${success} erfolgreich, ${failed} fehlgeschlagen.`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
```

- [ ] **Step 2: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 3: Script testlaufen (dry run mit echten Daten)**

```bash
npx tsx scripts/backfill-nutrition.ts
```

Expected: Ausgabe wie `[1/12] Apfelkuchen… ✓ (342 kcal, 5.2 g Eiweiß)` usw.

- [ ] **Step 4: Commit**

```bash
git add scripts/backfill-nutrition.ts
git commit -m "feat: add backfill script for nutrition estimation"
```

---

### Task 10: Full Regression + Push

- [ ] **Step 1: Vollständige Regression ausführen**

```bash
npm run test:regression
```

Expected: alle Unit-, Integration- und E2E-Tests grün

- [ ] **Step 2: Push**

```bash
git push
```

---

## Verifikations-Checkliste

1. `npm run test:regression` — alle Suites grün
2. Unit-Tests `estimateNutrition`: JSON-Parsing, Markdown-Strip, null bei Fehler, Rounding
3. Unit-Tests `syncProteinreichTag`: Add bei > 25 g, Remove bei ≤ 25 g, Remove bei null, Idempotenz
4. Manueller Smoke-Test: Neues Rezept erstellen → Detailseite zeigt Nährwerte
5. Manueller Smoke-Test: Rezept bearbeiten (Zutaten ändern) → Nährwerte werden aktualisiert
6. Manueller Smoke-Test: Protein-reiches Rezept (> 25 g) → Tag `proteinreich` erscheint
7. Backfill: `npx tsx scripts/backfill-nutrition.ts` läuft für alle Bestandsrezepte durch
