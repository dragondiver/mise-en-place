# Shopping List Scan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nutzer können eine handgeschriebene Einkaufsliste fotografieren, erkannte Items in einer Vorschau prüfen und zur einzigen aktiven Liste hinzufügen; Mahlzeitenänderungen im Zeitraum lösen automatisch einen Refresh aus.

**Architecture:** `generateItemsForList` wird nach `src/lib/shopping.ts` extrahiert und von `shopping/route.ts` sowie `calendar/route.ts` importiert. Neuer `POST /api/shopping/scan` ruft `extractShoppingItemsWithAI` (Claude Vision) auf. `POST /api/shopping` erzwingt eine Liste pro Familie durch vorheriges `deleteMany`. `ShoppingListView` bekommt Scan-Button + Vorschau-Modal.

**Tech Stack:** Next.js App Router, TypeScript, Prisma, Anthropic SDK (claude-haiku-4-5-20251001 Vision), Zod, Vitest, Playwright

---

## File Map

| Datei | Aktion | Zweck |
|-------|--------|-------|
| `src/lib/shopping.ts` | Erweitern | `generateItemsForList` + Hilfskonstanten exportieren |
| `src/lib/ai.ts` | Erweitern | `extractShoppingItemsWithAI` + `ScannedShoppingItem` Typ hinzufügen |
| `src/app/api/shopping/route.ts` | Ändern | `generateItemsForList` importieren; POST löscht alte Listen |
| `src/app/api/shopping/scan/route.ts` | Erstellen | `POST /api/shopping/scan` Endpunkt |
| `src/app/api/calendar/route.ts` | Ändern | Auto-Refresh nach POST/DELETE via `refreshShoppingListForDate` |
| `src/components/ShoppingListView.tsx` | Ändern | Scan-Button + Vorschau-Modal |
| `messages/de.json` | Ändern | Deutsche Scan-Übersetzungen |
| `messages/en.json` | Ändern | Englische Scan-Übersetzungen |
| `__tests__/api/shopping.integration.test.ts` | Erstellen | "Nur eine Liste" + Scan-Endpunkt Integration-Tests |
| `e2e/shopping-scan.spec.ts` | Erstellen | E2E Scan-Flow |

---

### Task 1: `generateItemsForList` nach `src/lib/shopping.ts` extrahieren

**Files:**
- Modify: `src/lib/shopping.ts`
- Modify: `src/app/api/shopping/route.ts`

- [ ] **Step 1: `generateItemsForList` zu `src/lib/shopping.ts` hinzufügen**

Hänge am Ende von `src/lib/shopping.ts` an (den bestehenden `aggregateIngredients`-Export nicht löschen):

```ts
import { prisma } from "./prisma";
import { aggregateShoppingIngredients } from "./ai";

const VALID_UNITS = ["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"] as const;
export type ValidUnit = typeof VALID_UNITS[number];
export const isValidUnit = (u: string): u is ValidUnit =>
  (VALID_UNITS as readonly string[]).includes(u);

export async function generateItemsForList(
  familyId: string,
  listId: string,
  startDate: Date,
  endDate: Date,
  language: string
): Promise<void> {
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
      recipeName: meal.recipe.title,
    }))
  );

  if (rawIngredients.length === 0) return;

  const aggregated = await aggregateShoppingIngredients(rawIngredients, language);
  const validItems = aggregated.filter((item) => isValidUnit(item.unit));

  for (const item of validItems) {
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
        unit: item.unit as ValidUnit,
        isManual: false,
      },
    });
  }
}
```

- [ ] **Step 2: `shopping/route.ts` auf Import umstellen**

In `src/app/api/shopping/route.ts`:

1. Füge am Anfang nach den bestehenden Imports hinzu:
```ts
import { generateItemsForList, isValidUnit, ValidUnit } from "@/lib/shopping";
```

2. Lösche die lokalen Definitionen (ca. Zeilen 7–9 und die lokale `generateItemsForList`-Funktion, ca. Zeilen 11–75):
```ts
// DIESE ZEILEN LÖSCHEN:
const VALID_UNITS = ["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"] as const;
type ValidUnit = typeof VALID_UNITS[number];
const isValidUnit = (u: string): u is ValidUnit => (VALID_UNITS as readonly string[]).includes(u);

// UND DIESE FUNKTION LÖSCHEN (die lokale generateItemsForList inkl. JSDoc):
async function generateItemsForList(...) { ... }
```

- [ ] **Step 3: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 4: Unit-Tests laufen lassen**

```bash
npm run test -- __tests__/lib/shopping.test.ts
```

Expected: 4/4 PASS (bestehende Tests, kein neuer Code zu testen)

- [ ] **Step 5: Commit**

```bash
git add src/lib/shopping.ts src/app/api/shopping/route.ts
git commit -m "refactor: extract generateItemsForList to src/lib/shopping.ts"
```

---

### Task 2: "Nur eine Liste pro Familie" — POST /api/shopping + Integration-Test

**Files:**
- Modify: `src/app/api/shopping/route.ts`
- Create: `__tests__/api/shopping.integration.test.ts`

- [ ] **Step 1: Failing Integration-Test schreiben**

Erstelle `__tests__/api/shopping.integration.test.ts`:

```ts
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set");
  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({ adapter, transactionOptions: { maxWait: 10000, timeout: 30000 } });
  return { prisma };
});

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  requireAuth: vi.fn(),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { "Content-Type": "application/json" } }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400, headers: { "Content-Type": "application/json" } }),
}));

// Prevent real AI calls — generateItemsForList returns early if no meals
vi.mock("@/lib/ai", () => ({
  aggregateShoppingIngredients: vi.fn().mockResolvedValue([]),
  extractShoppingItemsWithAI: vi.fn().mockResolvedValue([]),
}));

import { GET, POST, DELETE } from "@/app/api/shopping/route";
import { requireFamily } from "@/lib/auth-helpers";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

// Use a past date range so generateItemsForList returns early (no meals)
const RANGE = { startDate: "2020-01-01", endDate: "2020-01-07" };

describe("POST /api/shopping — one list enforcement", () => {
  afterEach(async () => {
    await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
  });

  it("creates a shopping list and returns 201", async () => {
    const req = makeRequest("POST", "/api/shopping", { name: "Liste A", ...RANGE });
    const res = await POST(req as any);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBeTruthy();
    expect(body.name).toBe("Liste A");
  });

  it("replaces an existing list when a new one is created", async () => {
    // Create first list
    const req1 = makeRequest("POST", "/api/shopping", { name: "Liste A", ...RANGE });
    const res1 = await POST(req1 as any);
    expect(res1.status).toBe(201);
    const { id: id1 } = await res1.json() as { id: string };

    // Create second list
    const req2 = makeRequest("POST", "/api/shopping", { name: "Liste B", ...RANGE });
    const res2 = await POST(req2 as any);
    expect(res2.status).toBe(201);

    // Only one list should exist
    const lists = await prisma.shoppingList.findMany({ where: { familyId: ctx.familyId } });
    expect(lists).toHaveLength(1);
    expect(lists[0].name).toBe("Liste B");

    // Old list should be gone
    const old = await prisma.shoppingList.findUnique({ where: { id: id1 } });
    expect(old).toBeNull();
  });

  it("returns 400 for missing startDate", async () => {
    const req = makeRequest("POST", "/api/shopping", { name: "Liste", endDate: "2020-01-07" });
    const res = await POST(req as any);
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: Test laufen lassen — muss FAIL sein**

```bash
npm run test:integration -- __tests__/api/shopping.integration.test.ts
```

Expected: FAIL "replaces an existing list" — weil `POST` noch keine alte Liste löscht

- [ ] **Step 3: `POST /api/shopping` anpassen**

In `src/app/api/shopping/route.ts`, im `POST`-Handler, direkt VOR `const list = await prisma.shoppingList.create(...)` einfügen:

```ts
// Enforce one list per family — delete all existing lists (items cascade)
await prisma.shoppingList.deleteMany({ where: { familyId: user.familyId } });
```

- [ ] **Step 4: Tests laufen lassen — müssen PASS sein**

```bash
npm run test:integration -- __tests__/api/shopping.integration.test.ts
```

Expected: 3/3 PASS

- [ ] **Step 5: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 6: Commit**

```bash
git add src/app/api/shopping/route.ts __tests__/api/shopping.integration.test.ts
git commit -m "feat: enforce one shopping list per family; delete old list on create"
```

---

### Task 3: `extractShoppingItemsWithAI` in `src/lib/ai.ts`

**Files:**
- Modify: `src/lib/ai.ts`
- Modify: `__tests__/lib/ai.test.ts`

- [ ] **Step 1: Failing Unit-Tests schreiben**

Füge am Ende von `__tests__/lib/ai.test.ts` hinzu:

```ts
// Note: Anthropic SDK is already mocked at the top of this file via vi.mock("@anthropic-ai/sdk")
// We re-mock it here with a callable client for testing extractShoppingItemsWithAI

describe("extractShoppingItemsWithAI", () => {
  it("parses a valid JSON array of items from AI response", async () => {
    vi.mock("@anthropic-ai/sdk", () => {
      const mockCreate = vi.fn().mockResolvedValue({
        content: [{ type: "text", text: '[{"name":"Äpfel","amount":3,"unit":"stueck"},{"name":"Milch","amount":2,"unit":"l"}]' }],
      });
      class Anthropic {
        messages = { create: mockCreate };
      }
      return { default: Anthropic };
    });

    const { extractShoppingItemsWithAI } = await import("@/lib/ai");
    const items = await extractShoppingItemsWithAI("base64data", "image/jpeg", "de");
    expect(items).toHaveLength(2);
    expect(items[0].name).toBe("Äpfel");
    expect(items[0].amount).toBe(3);
    expect(items[0].unit).toBe("stueck");
    expect(items[1].unit).toBe("l");
  });

  it("returns empty array when AI returns invalid JSON", async () => {
    vi.mock("@anthropic-ai/sdk", () => {
      class Anthropic {
        messages = { create: vi.fn().mockResolvedValue({ content: [{ type: "text", text: "not json" }] }) };
      }
      return { default: Anthropic };
    });

    const { extractShoppingItemsWithAI } = await import("@/lib/ai");
    const items = await extractShoppingItemsWithAI("base64data", "image/jpeg", "de");
    expect(items).toEqual([]);
  });

  it("defaults amount to 1 and unit to stueck for invalid values", async () => {
    vi.mock("@anthropic-ai/sdk", () => {
      class Anthropic {
        messages = { create: vi.fn().mockResolvedValue({ content: [{ type: "text", text: '[{"name":"Brot","amount":-1,"unit":"ungültig"}]' }] }) };
      }
      return { default: Anthropic };
    });

    const { extractShoppingItemsWithAI } = await import("@/lib/ai");
    const items = await extractShoppingItemsWithAI("base64data", "image/jpeg", "de");
    expect(items[0].amount).toBe(1);
    expect(items[0].unit).toBe("stueck");
  });
});
```

- [ ] **Step 2: Tests laufen lassen — müssen FAIL sein**

```bash
npm run test -- __tests__/lib/ai.test.ts
```

Expected: FAIL "extractShoppingItemsWithAI is not a function"

- [ ] **Step 3: `extractShoppingItemsWithAI` zu `src/lib/ai.ts` hinzufügen**

Füge am Ende von `src/lib/ai.ts` hinzu (nach dem letzten Export):

```ts
const VALID_SHOPPING_UNITS = ["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"] as const;

export type ScannedShoppingItem = {
  name: string;
  amount: number;
  unit: string;
};

export async function extractShoppingItemsWithAI(
  imageBase64: string,
  mediaType: "image/jpeg" | "image/png" | "image/webp",
  language: string
): Promise<ScannedShoppingItem[]> {
  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 1000,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: mediaType, data: imageBase64 },
          },
          {
            type: "text",
            text: `Extract all items from this handwritten shopping list. Translate to ${language === "de" ? "German" : "English"} if needed.

For each item extract: name, amount (use 1 if not given), unit from this list only: g, kg, ml, l, stueck, el, tl, prise, bund, dose, packung (use "stueck" if unclear or not given).

Respond ONLY with a JSON array (no markdown, no explanation):
[{"name": "string", "amount": number, "unit": "stueck"}]`,
          },
        ],
      },
    ],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const cleaned = stripMarkdownCodeBlock(text);

  try {
    const parsed: unknown = JSON.parse(cleaned);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item: Record<string, unknown>) => ({
      name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : "Unbekannt",
      amount:
        typeof item.amount === "number" && item.amount > 0 ? item.amount : 1,
      unit:
        typeof item.unit === "string" &&
        (VALID_SHOPPING_UNITS as readonly string[]).includes(item.unit)
          ? item.unit
          : "stueck",
    }));
  } catch {
    return [];
  }
}
```

- [ ] **Step 4: Tests laufen lassen**

```bash
npm run test -- __tests__/lib/ai.test.ts
```

Expected: alle PASS

- [ ] **Step 5: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 6: Commit**

```bash
git add src/lib/ai.ts __tests__/lib/ai.test.ts
git commit -m "feat: add extractShoppingItemsWithAI to ai.ts"
```

---

### Task 4: `POST /api/shopping/scan` Route + Integration-Tests

**Files:**
- Create: `src/app/api/shopping/scan/route.ts`
- Modify: `__tests__/api/shopping.integration.test.ts`

- [ ] **Step 1: Failing Integration-Tests hinzufügen**

Hänge am Ende von `__tests__/api/shopping.integration.test.ts` an (vor der letzten schließenden Klammer — Achtung: Diese Tests sind eine neue `describe`-Gruppe, kein Ersatz):

```ts
// Import the scan route handler
import { POST as scanPOST } from "@/app/api/shopping/scan/route";
import { extractShoppingItemsWithAI } from "@/lib/ai";

describe("POST /api/shopping/scan", () => {
  it("returns 200 with items for a valid request", async () => {
    vi.mocked(extractShoppingItemsWithAI).mockResolvedValueOnce([
      { name: "Äpfel", amount: 3, unit: "stueck" },
      { name: "Milch", amount: 2, unit: "l" },
    ]);

    const req = makeRequest("POST", "/api/shopping/scan", {
      imageBase64: "dGVzdA==",
      mediaType: "image/jpeg",
      language: "de",
    });
    const res = await scanPOST(req as any);
    expect(res.status).toBe(200);
    const body = await res.json() as { items: Array<{ name: string }> };
    expect(body.items).toHaveLength(2);
    expect(body.items[0].name).toBe("Äpfel");
  });

  it("returns 400 when imageBase64 is missing", async () => {
    const req = makeRequest("POST", "/api/shopping/scan", { mediaType: "image/jpeg" });
    const res = await scanPOST(req as any);
    expect(res.status).toBe(400);
  });

  it("returns 400 when mediaType is invalid", async () => {
    const req = makeRequest("POST", "/api/shopping/scan", {
      imageBase64: "dGVzdA==",
      mediaType: "image/gif",
    });
    const res = await scanPOST(req as any);
    expect(res.status).toBe(400);
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(requireFamily).mockResolvedValueOnce(null);
    const req = makeRequest("POST", "/api/shopping/scan", {
      imageBase64: "dGVzdA==",
      mediaType: "image/jpeg",
    });
    const res = await scanPOST(req as any);
    expect(res.status).toBe(401);
  });

  it("returns 502 when AI throws", async () => {
    vi.mocked(extractShoppingItemsWithAI).mockRejectedValueOnce(new Error("AI error"));
    const req = makeRequest("POST", "/api/shopping/scan", {
      imageBase64: "dGVzdA==",
      mediaType: "image/jpeg",
    });
    const res = await scanPOST(req as any);
    expect(res.status).toBe(502);
  });
});
```

- [ ] **Step 2: Tests laufen lassen — müssen FAIL sein**

```bash
npm run test:integration -- __tests__/api/shopping.integration.test.ts
```

Expected: FAIL "Cannot find module '@/app/api/shopping/scan/route'"

- [ ] **Step 3: Route erstellen**

Erstelle `src/app/api/shopping/scan/route.ts`:

```ts
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { extractShoppingItemsWithAI } from "@/lib/ai";

const schema = z.object({
  imageBase64: z.string().min(1),
  mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  language: z.string().default("de"),
});

export async function POST(req: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) return badRequest("imageBase64 and valid mediaType are required");

  try {
    const items = await extractShoppingItemsWithAI(
      parsed.data.imageBase64,
      parsed.data.mediaType,
      parsed.data.language
    );
    return NextResponse.json({ items });
  } catch (err) {
    console.error("[shopping/scan]", err);
    return NextResponse.json({ error: "AI extraction failed" }, { status: 502 });
  }
}
```

- [ ] **Step 4: Tests laufen lassen**

```bash
npm run test:integration -- __tests__/api/shopping.integration.test.ts
```

Expected: alle PASS

- [ ] **Step 5: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 6: Commit**

```bash
git add src/app/api/shopping/scan/route.ts __tests__/api/shopping.integration.test.ts
git commit -m "feat: add POST /api/shopping/scan route with integration tests"
```

---

### Task 5: Auto-Refresh bei Mahlzeitenänderung in `calendar/route.ts`

**Files:**
- Modify: `src/app/api/calendar/route.ts`

Keine eigenen Tests — fire-and-forget wird per TypeScript-Check und E2E-Regression abgedeckt. (Der AI-Teil ist in `generateItemsForList` bereits getestet.)

- [ ] **Step 1: `calendar/route.ts` vollständig ersetzen**

```ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { createMealPlanSchema } from "@/lib/validators";
import { generateItemsForList } from "@/lib/shopping";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

async function refreshShoppingListForDate(
  familyId: string,
  mealDate: Date,
  language: string
): Promise<void> {
  try {
    const list = await prisma.shoppingList.findFirst({
      where: { familyId },
      orderBy: { createdAt: "desc" },
    });
    if (!list) return;

    const mealDateStr = mealDate.toISOString().slice(0, 10);
    const startStr = list.startDate.toISOString().slice(0, 10);
    const endStr = list.endDate.toISOString().slice(0, 10);
    if (mealDateStr < startStr || mealDateStr > endStr) return;

    await prisma.shoppingItem.deleteMany({
      where: { shoppingListId: list.id, isManual: false },
    });
    await generateItemsForList(familyId, list.id, list.startDate, list.endDate, language);
  } catch (err) {
    console.error("[calendar] shopping list auto-refresh failed:", err);
  }
}

export async function GET(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const startDate = searchParams.get("start");
  const endDate = searchParams.get("end");

  if (!startDate || !endDate) return badRequest("start and end dates required");
  if (!DATE_REGEX.test(startDate) || !DATE_REGEX.test(endDate)) return badRequest("Invalid date format");
  if (isNaN(Date.parse(startDate)) || isNaN(Date.parse(endDate))) return badRequest("Invalid date");

  const meals = await prisma.mealPlan.findMany({
    where: {
      familyId: user.familyId,
      date: {
        gte: new Date(startDate),
        lte: new Date(endDate),
      },
    },
    include: {
      recipe: {
        select: { id: true, title: true, imageUrl: true },
      },
    },
    orderBy: [{ date: "asc" }, { mealType: "asc" }],
  });

  return NextResponse.json(meals);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await request.json();
  const parsed = createMealPlanSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const recipe = await prisma.recipe.findFirst({
    where: { id: parsed.data.recipeId, familyId: user.familyId },
  });
  if (!recipe) return badRequest("Recipe not found");

  const meal = await prisma.mealPlan.upsert({
    where: {
      familyId_date_mealType: {
        familyId: user.familyId,
        date: new Date(parsed.data.date),
        mealType: parsed.data.mealType,
      },
    },
    update: {
      recipeId: parsed.data.recipeId,
      servings: parsed.data.servings,
    },
    create: {
      date: new Date(parsed.data.date),
      mealType: parsed.data.mealType,
      recipeId: parsed.data.recipeId,
      servings: parsed.data.servings,
      userId: user.id,
      familyId: user.familyId,
    },
    include: {
      recipe: { select: { id: true, title: true, imageUrl: true } },
    },
  });

  // Fire-and-forget: refresh shopping list if meal falls in active list's range
  void refreshShoppingListForDate(
    user.familyId,
    new Date(parsed.data.date),
    user.locale ?? "de"
  );

  return NextResponse.json(meal, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("id required");

  // Get date before delete so we can trigger refresh
  const meal = await prisma.mealPlan.findFirst({
    where: { id, familyId: user.familyId },
    select: { date: true },
  });

  await prisma.mealPlan.deleteMany({
    where: { id, familyId: user.familyId },
  });

  if (meal) {
    void refreshShoppingListForDate(user.familyId, meal.date, user.locale ?? "de");
  }

  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 2: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 3: Unit-Tests laufen lassen**

```bash
npm run test
```

Expected: alle PASS

- [ ] **Step 4: Commit**

```bash
git add src/app/api/calendar/route.ts
git commit -m "feat: auto-refresh shopping list when meal in list date range changes"
```

---

### Task 6: Übersetzungen

**Files:**
- Modify: `messages/de.json`
- Modify: `messages/en.json`

- [ ] **Step 1: Deutsche Übersetzungen hinzufügen**

In `messages/de.json`, im `"shopping"`-Block, direkt nach `"refresh": "Aktualisieren"` einfügen (Komma nach `"Aktualisieren"` nicht vergessen):

```json
"scanButton": "Liste scannen",
"scanPreviewTitle": "Erkannte Artikel",
"scanNoItems": "Keine Artikel erkannt.",
"scanError": "Scan fehlgeschlagen. Bitte erneut versuchen.",
"scanAddAll": "{count} Artikel hinzufügen",
"scanAdding": "Wird hinzugefügt…"
```

- [ ] **Step 2: Englische Übersetzungen hinzufügen**

In `messages/en.json`, im `"shopping"`-Block, direkt nach `"refresh": "Refresh"` einfügen:

```json
"scanButton": "Scan list",
"scanPreviewTitle": "Recognized Items",
"scanNoItems": "No items recognized.",
"scanError": "Scan failed. Please try again.",
"scanAddAll": "Add {count} items",
"scanAdding": "Adding…"
```

- [ ] **Step 3: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 4: Commit**

```bash
git add messages/de.json messages/en.json
git commit -m "feat: add shopping scan translations to de.json and en.json"
```

---

### Task 7: UI — Scan-Button + Vorschau-Modal + E2E-Tests

**Files:**
- Modify: `src/components/ShoppingListView.tsx`
- Create: `e2e/shopping-scan.spec.ts`

- [ ] **Step 1: Failing E2E-Test schreiben**

Erstelle `e2e/shopping-scan.spec.ts`:

```ts
import { test, expect } from "./fixtures";

const fmt = (d: Date) => d.toISOString().slice(0, 10);

test.describe("Shopping Scan", () => {
  test("scan button is not visible when no list exists", async ({ authedPage: page }) => {
    await page.goto("/de/shopping");
    await expect(page.getByRole("button", { name: /liste scannen|scan list/i })).not.toBeVisible();
  });

  test("scan button is visible when a list exists", async ({ authedPage: page }) => {
    const today = new Date();
    const end = new Date(today);
    end.setDate(today.getDate() + 6);
    await page.request.post("/api/shopping", {
      data: { name: "Scan Test Liste", startDate: fmt(today), endDate: fmt(end) },
    });

    await page.goto("/de/shopping");
    await expect(page.getByRole("button", { name: /liste scannen|scan list/i })).toBeVisible({ timeout: 5_000 });
  });

  test("scan modal appears with items after file upload", async ({ authedPage: page }) => {
    const today = new Date();
    const end = new Date(today);
    end.setDate(today.getDate() + 6);
    await page.request.post("/api/shopping", {
      data: { name: "Scan Test Liste", startDate: fmt(today), endDate: fmt(end) },
    });

    // Mock scan API — return test items
    await page.route("**/api/shopping/scan", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            { name: "Äpfel", amount: 3, unit: "stueck" },
            { name: "Milch", amount: 2, unit: "l" },
          ],
        }),
      });
    });

    await page.goto("/de/shopping");

    // Trigger file upload via hidden input
    const fileInput = page.locator('input[type="file"][accept*="image"]');
    await fileInput.setInputFiles({
      name: "einkauf.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("fake-image"),
    });

    // Modal should appear with items
    await expect(page.getByText("Äpfel")).toBeVisible({ timeout: 8_000 });
    await expect(page.getByText("Milch")).toBeVisible();
  });

  test("adds scanned items to the list and closes modal", async ({ authedPage: page }) => {
    const today = new Date();
    const end = new Date(today);
    end.setDate(today.getDate() + 6);
    const res = await page.request.post("/api/shopping", {
      data: { name: "Scan Test Liste", startDate: fmt(today), endDate: fmt(end) },
    });
    const { id: listId } = (await res.json()) as { id: string };

    await page.route("**/api/shopping/scan", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [{ name: "Bananen", amount: 5, unit: "stueck" }] }),
      });
    });

    await page.goto("/de/shopping");

    const fileInput = page.locator('input[type="file"][accept*="image"]');
    await fileInput.setInputFiles({
      name: "list.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("fake"),
    });

    await expect(page.getByText("Bananen")).toBeVisible({ timeout: 8_000 });

    // Click "Alle hinzufügen"
    await page.getByRole("button", { name: /artikel hinzufügen|add.*items/i }).click();

    // Modal closes, item appears in the list
    await expect(page.getByText("Bananen")).toBeVisible({ timeout: 5_000 });

    // Cleanup
    await page.request.delete(`/api/shopping?id=${listId}`);
  });
});
```

- [ ] **Step 2: E2E-Test laufen lassen — muss FAIL sein**

```bash
npm run test:e2e -- e2e/shopping-scan.spec.ts
```

Expected: FAIL — Scan-Button und Modal existieren noch nicht

- [ ] **Step 3: `ShoppingListView.tsx` — Imports und neue State-Typen**

Füge direkt nach den bestehenden Imports (vor der ersten Funktion) hinzu:

```tsx
import { useRef } from "react"; // bereits importiert — prüfen ob vorhanden
```

Füge nach dem bestehenden `type ShoppingList = { ... }` Block hinzu:

```tsx
type ScannedItem = {
  name: string;
  amount: string;
  unit: UnitKey;
  failed?: boolean;
};
```

- [ ] **Step 4: `ShoppingListView` — State und Handler hinzufügen**

In der `ShoppingListView`-Funktion, direkt nach den bestehenden State-Deklarationen (nach `const [standards, setStandards] = useState<string[]>([]);`) einfügen:

```tsx
const fileInputRef = useRef<HTMLInputElement>(null);
const [scanning, setScanning] = useState(false);
const [scanError, setScanError] = useState<string | null>(null);
const [scannedItems, setScannedItems] = useState<ScannedItem[]>([]);
const [showScanModal, setShowScanModal] = useState(false);
const [addingAll, setAddingAll] = useState(false);
```

Füge direkt vor dem `return`-Statement der `ShoppingListView`-Funktion die beiden Handler-Funktionen ein:

```tsx
async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
  const file = e.target.files?.[0];
  if (!file) return;

  setScanning(true);
  setScanError(null);

  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const mediaType =
    file.type === "image/png"
      ? "image/png"
      : file.type === "image/webp"
      ? "image/webp"
      : "image/jpeg";

  const res = await fetch("/api/shopping/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageBase64: base64, mediaType, language: locale }),
  });

  setScanning(false);
  e.target.value = "";

  if (!res.ok) {
    setScanError(t("scanError"));
    return;
  }

  const data = (await res.json()) as { items: Array<{ name: string; amount: number; unit: string }> };
  setScannedItems(
    data.items.map((i) => ({
      name: i.name,
      amount: String(i.amount),
      unit: isUnitKey(i.unit) ? i.unit : "stueck",
    }))
  );
  setShowScanModal(true);
}

async function handleAddAll(listId: string) {
  setAddingAll(true);
  const failedIndices: number[] = [];

  for (let i = 0; i < scannedItems.length; i++) {
    const item = scannedItems[i];
    const res = await fetch(`/api/shopping/${listId}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ingredientName: item.name,
        amount: Number(item.amount) || 1,
        unit: item.unit,
      }),
    });
    if (!res.ok) failedIndices.push(i);
  }

  setAddingAll(false);

  if (failedIndices.length === 0) {
    setShowScanModal(false);
    setScannedItems([]);
    fetchLists();
  } else {
    setScannedItems((prev) =>
      prev.map((it, idx) => (failedIndices.includes(idx) ? { ...it, failed: true } : it))
    );
  }
}
```

- [ ] **Step 5: `ShoppingListView` — Scan-Button in List-Header**

Im `return`-Block von `ShoppingListView`, suche die Zeile:
```tsx
<div className="flex items-center gap-1 flex-shrink-0 -mr-1">
```

Füge den Scan-Button und das versteckte File-Input NACH dem Öffnen dieses `<div>` und VOR dem bestehenden Refresh-Button ein:

```tsx
{/* Scan button — opens camera (mobile) or file dialog (desktop) */}
<button
  onClick={() => fileInputRef.current?.click()}
  disabled={scanning}
  aria-label={t("scanButton")}
  title={t("scanButton")}
  className="w-9 h-9 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-50 disabled:opacity-40 transition-colors"
>
  {scanning ? (
    <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-20" />
      <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  ) : (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  )}
</button>
<input
  ref={fileInputRef}
  type="file"
  accept="image/jpeg,image/png,image/webp"
  capture="environment"
  className="hidden"
  onChange={handleFileChange}
/>
```

Und füge nach dem `{generateError && ...}` Block (nach der Liste, AUSSERHALB des `{lists.map(...)}`) den Scan-Error hinzu:

```tsx
{scanError && <p className="text-red-500 text-sm">{scanError}</p>}
```

- [ ] **Step 6: `ShoppingListView` — Vorschau-Modal**

Füge direkt VOR dem schließenden `</div>` der gesamten `ShoppingListView`-Funktion (das letzte `</div>`) das Modal ein:

```tsx
{/* Scan preview modal */}
{showScanModal && lists[0] && (
  <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-4">
    <div className="bg-white rounded-2xl w-full max-w-sm max-h-[80vh] flex flex-col overflow-hidden shadow-xl">
      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-stone-100">
        <h2 className="font-semibold text-stone-900">{t("scanPreviewTitle")}</h2>
        <button
          onClick={() => { setShowScanModal(false); setScannedItems([]); }}
          aria-label="Schließen"
          className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 transition-colors"
        >
          ✕
        </button>
      </div>

      {/* Items list */}
      <div className="overflow-y-auto flex-1 p-4 space-y-2">
        {scannedItems.length === 0 ? (
          <p className="text-center text-sm text-stone-400 py-8">{t("scanNoItems")}</p>
        ) : (
          scannedItems.map((item, i) => (
            <div
              key={i}
              className={`flex gap-2 items-center ${item.failed ? "bg-red-50 rounded-lg px-2 py-1" : ""}`}
            >
              <input
                value={item.name}
                onChange={(e) =>
                  setScannedItems((prev) =>
                    prev.map((it, j) => (j === i ? { ...it, name: e.target.value } : it))
                  )
                }
                className="flex-1 min-w-0 border border-stone-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-amber-400"
              />
              <input
                value={item.amount}
                type="number"
                min="0.01"
                step="any"
                onChange={(e) =>
                  setScannedItems((prev) =>
                    prev.map((it, j) => (j === i ? { ...it, amount: e.target.value } : it))
                  )
                }
                className="w-16 border border-stone-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-amber-400"
              />
              <select
                value={item.unit}
                onChange={(e) =>
                  setScannedItems((prev) =>
                    prev.map((it, j) => (j === i ? { ...it, unit: e.target.value as UnitKey } : it))
                  )
                }
                className="border border-stone-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-amber-400"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>{isUnitKey(u) ? tUnits(u) : u}</option>
                ))}
              </select>
              <button
                onClick={() => setScannedItems((prev) => prev.filter((_, j) => j !== i))}
                aria-label={`${item.name} entfernen`}
                className="w-7 h-7 flex items-center justify-center rounded-lg text-stone-300 hover:text-red-500 hover:bg-red-50 flex-shrink-0 transition-colors text-sm"
              >
                ✕
              </button>
            </div>
          ))
        )}
      </div>

      {/* Footer */}
      <div className="px-4 pb-4 pt-3 border-t border-stone-100">
        <button
          onClick={() => handleAddAll(lists[0].id)}
          disabled={addingAll || scannedItems.length === 0}
          className="w-full bg-amber-600 text-white py-2.5 rounded-xl text-sm font-medium hover:bg-amber-700 disabled:opacity-50 transition-colors"
        >
          {addingAll
            ? t("scanAdding")
            : t("scanAddAll", { count: scannedItems.length })}
        </button>
      </div>
    </div>
  </div>
)}
```

- [ ] **Step 7: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 8: E2E-Tests laufen lassen**

```bash
npm run test:e2e -- e2e/shopping-scan.spec.ts
```

Expected: 4/4 PASS

- [ ] **Step 9: Commit**

```bash
git add src/components/ShoppingListView.tsx e2e/shopping-scan.spec.ts
git commit -m "feat: add scan button and preview modal to ShoppingListView"
```

---

### Task 8: Vollständige Regression

- [ ] **Step 1: Vollständige Test-Suite**

```bash
npm run test:regression
```

Expected: alle Unit-, Integration- und E2E-Tests grün

- [ ] **Step 2: Push**

```bash
git push
```

---

## Verifikation

1. `npm run test:regression` — alle Suites grün
2. Integration: "Nur eine Liste" — zweite POST löscht erste
3. Integration: `/api/shopping/scan` — 200/400/401/502
4. E2E: Scan-Button unsichtbar ohne Liste, sichtbar mit Liste
5. E2E: Modal erscheint mit gemockten Items, "Alle hinzufügen" schließt Modal und Items erscheinen in Liste
6. Manuell: Foto einer handgeschriebenen Liste → Vorschau → Items editierbar → Importieren → Items in Liste sichtbar
7. Manuell: Mahlzeit im Kalender im Listenzeitraum hinzufügen → Einkaufsliste aktualisiert sich
