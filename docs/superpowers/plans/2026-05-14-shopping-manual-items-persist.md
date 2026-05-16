# Shopping List: Manuelle Items beim Generieren erhalten

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Manuelle, nicht-abgehakte Shopping-Items die heute hinzugefügt wurden, überleben eine Neugenerierung der Einkaufsliste (POST `/api/shopping`).

**Architecture:** `createdAt` wird zu `ShoppingItem` hinzugefügt. Im POST-Handler werden manuelle Items vom heutigen Tag (UTC) vor dem Löschen der alten Liste gesammelt und nach dem Erstellen der neuen Liste re-insertiert. Keine UI-Änderungen.

**Tech Stack:** Next.js App Router, Prisma, PostgreSQL, Vitest (integration tests)

---

## File Map

| File | Action |
|------|--------|
| `prisma/schema.prisma` | `createdAt DateTime @default(now())` zu `ShoppingItem` hinzufügen |
| `prisma/migrations/…` | Migration via `prisma migrate dev` |
| `src/app/api/shopping/route.ts` | POST-Handler: manuelle Items vor Löschen sammeln, nach Erstellen re-inserieren |
| `__tests__/api/shopping.integration.test.ts` | Neue Testfälle für das Persist-Verhalten |

---

### Task 1: Schema-Änderung + Migration

**Files:**
- Modify: `prisma/schema.prisma`

- [ ] **Step 1: Schema bearbeiten**

In `prisma/schema.prisma`, das `ShoppingItem`-Modell (aktuell Zeilen 241–252) von:

```prisma
model ShoppingItem {
  id       String  @id @default(uuid())
  amount   Decimal
  unit     Unit
  checked  Boolean @default(false)
  isManual Boolean @default(false)

  shoppingListId String
  shoppingList   ShoppingList @relation(fields: [shoppingListId], references: [id], onDelete: Cascade)
  ingredientId   String
  ingredient     Ingredient   @relation(fields: [ingredientId], references: [id])
}
```

zu:

```prisma
model ShoppingItem {
  id        String   @id @default(uuid())
  amount    Decimal
  unit      Unit
  checked   Boolean  @default(false)
  isManual  Boolean  @default(false)
  createdAt DateTime @default(now())

  shoppingListId String
  shoppingList   ShoppingList @relation(fields: [shoppingListId], references: [id], onDelete: Cascade)
  ingredientId   String
  ingredient     Ingredient   @relation(fields: [ingredientId], references: [id])
}
```

- [ ] **Step 2: Migration erstellen**

```bash
cd /Users/florian/Development/railway
npx prisma migrate dev --name add_created_at_to_shopping_item
```

Expected: `Your database is now in sync with your schema.`

Bestehende Rows erhalten den Migrationszeitpunkt als `createdAt` — das ist korrekt und nicht problematisch.

- [ ] **Step 3: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler.

- [ ] **Step 4: Commit**

```bash
git add prisma/
git commit -m "feat: add createdAt to ShoppingItem"
```

---

### Task 2: POST-Handler erweitern

**Files:**
- Modify: `src/app/api/shopping/route.ts`

- [ ] **Step 1: Failing test schreiben**

In `__tests__/api/shopping.integration.test.ts`, einen neuen `describe`-Block nach dem bestehenden hinzufügen:

```typescript
import { PATCH } from "@/app/api/shopping/route";

describe("POST /api/shopping — manual items persist", () => {
  afterEach(async () => {
    await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
  });

  it("preserves today's unchecked manual items across regeneration", async () => {
    // 1. Create initial list
    const req1 = makeRequest("POST", "/api/shopping", { name: "Liste A", ...RANGE });
    const res1 = await POST(req1 as any);
    expect(res1.status).toBe(201);
    const { id: listId } = await res1.json() as { id: string };

    // 2. Add a manual item directly via Prisma
    const ingredient = await prisma.ingredient.upsert({
      where: { name: "Milch-test-persist" },
      update: {},
      create: { name: "Milch-test-persist", category: "Milchprodukte" },
    });
    await prisma.shoppingItem.create({
      data: {
        shoppingListId: listId,
        ingredientId: ingredient.id,
        amount: 2,
        unit: "l",
        isManual: true,
        // createdAt defaults to now() — today
      },
    });

    // 3. Regenerate list
    const req2 = makeRequest("POST", "/api/shopping", { name: "Liste B", ...RANGE });
    const res2 = await POST(req2 as any);
    expect(res2.status).toBe(201);
    const { id: newListId } = await res2.json() as { id: string };

    // 4. Manual item must be in new list
    const items = await prisma.shoppingItem.findMany({
      where: { shoppingListId: newListId, isManual: true },
      include: { ingredient: true },
    });
    expect(items).toHaveLength(1);
    expect(items[0].ingredient.name).toBe("Milch-test-persist");
    expect(Number(items[0].amount)).toBe(2);
    expect(items[0].unit).toBe("l");
  });

  it("does not preserve checked manual items", async () => {
    // 1. Create list
    const req1 = makeRequest("POST", "/api/shopping", { name: "Liste A", ...RANGE });
    const res1 = await POST(req1 as any);
    const { id: listId } = await res1.json() as { id: string };

    // 2. Add manual item, already checked
    const ingredient = await prisma.ingredient.upsert({
      where: { name: "Kaffee-test-checked" },
      update: {},
      create: { name: "Kaffee-test-checked", category: "Sonstiges" },
    });
    await prisma.shoppingItem.create({
      data: {
        shoppingListId: listId,
        ingredientId: ingredient.id,
        amount: 1,
        unit: "packung",
        isManual: true,
        checked: true,
      },
    });

    // 3. Regenerate
    const req2 = makeRequest("POST", "/api/shopping", { name: "Liste B", ...RANGE });
    await POST(req2 as any);
    const { id: newListId } = await (await POST(makeRequest("POST", "/api/shopping", { name: "Liste C", ...RANGE }) as any)).json() as { id: string };

    const items = await prisma.shoppingItem.findMany({
      where: { shoppingListId: newListId, isManual: true },
    });
    expect(items).toHaveLength(0);
  });

  it("does not preserve manual items from yesterday", async () => {
    // 1. Create list
    const req1 = makeRequest("POST", "/api/shopping", { name: "Liste A", ...RANGE });
    const res1 = await POST(req1 as any);
    const { id: listId } = await res1.json() as { id: string };

    // 2. Add manual item with yesterday's createdAt
    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const ingredient = await prisma.ingredient.upsert({
      where: { name: "Butter-test-yesterday" },
      update: {},
      create: { name: "Butter-test-yesterday", category: "Milchprodukte" },
    });
    await prisma.shoppingItem.create({
      data: {
        shoppingListId: listId,
        ingredientId: ingredient.id,
        amount: 250,
        unit: "g",
        isManual: true,
        createdAt: yesterday,
      },
    });

    // 3. Regenerate
    const req2 = makeRequest("POST", "/api/shopping", { name: "Liste B", ...RANGE });
    const res2 = await POST(req2 as any);
    const { id: newListId } = await res2.json() as { id: string };

    const items = await prisma.shoppingItem.findMany({
      where: { shoppingListId: newListId, isManual: true },
    });
    expect(items).toHaveLength(0);
  });

  it("does not preserve generated (non-manual) items", async () => {
    // 1. Create list
    const req1 = makeRequest("POST", "/api/shopping", { name: "Liste A", ...RANGE });
    const res1 = await POST(req1 as any);
    const { id: listId } = await res1.json() as { id: string };

    // 2. Add a generated item (isManual: false)
    const ingredient = await prisma.ingredient.upsert({
      where: { name: "Mehl-test-generated" },
      update: {},
      create: { name: "Mehl-test-generated", category: "Backzutaten" },
    });
    await prisma.shoppingItem.create({
      data: {
        shoppingListId: listId,
        ingredientId: ingredient.id,
        amount: 500,
        unit: "g",
        isManual: false,
      },
    });

    // 3. Regenerate
    const req2 = makeRequest("POST", "/api/shopping", { name: "Liste B", ...RANGE });
    const res2 = await POST(req2 as any);
    const { id: newListId } = await res2.json() as { id: string };

    const items = await prisma.shoppingItem.findMany({
      where: { shoppingListId: newListId, ingredient: { name: "Mehl-test-generated" } },
    });
    expect(items).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Tests laufen lassen — müssen FAIL**

```bash
npm run test:integration -- __tests__/api/shopping.integration.test.ts
```

Expected: Tests schlagen fehl (manuelle Items werden noch nicht übertragen).

- [ ] **Step 3: POST-Handler implementieren**

`src/app/api/shopping/route.ts` — die `POST`-Funktion komplett ersetzen:

```typescript
export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await request.json();
  const parsed = generateShoppingListSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const startDate = new Date(parsed.data.startDate);
  const endDate = new Date(parsed.data.endDate);

  // Collect today's unchecked manual items from the current list (if any)
  const todayUtc = new Date();
  todayUtc.setUTCHours(0, 0, 0, 0);

  const currentList = await prisma.shoppingList.findFirst({
    where: { familyId: user.familyId },
    include: {
      items: {
        where: { isManual: true, checked: false, createdAt: { gte: todayUtc } },
        select: { ingredientId: true, amount: true, unit: true },
      },
    },
  });
  const manualItemsToKeep = currentList?.items ?? [];

  // Enforce one list per family — delete all existing lists (items cascade) in a transaction
  const list = await prisma.$transaction(async (tx) => {
    await tx.shoppingList.deleteMany({ where: { familyId: user.familyId } });
    return tx.shoppingList.create({
      data: {
        name: parsed.data.name,
        startDate,
        endDate,
        familyId: user.familyId,
      },
    });
  });

  // Generate AI-aggregated items
  await generateItemsForList(
    user.familyId,
    list.id,
    startDate,
    endDate,
    body.language || "de"
  );

  // Re-insert today's manual items into the new list
  if (manualItemsToKeep.length > 0) {
    await prisma.shoppingItem.createMany({
      data: manualItemsToKeep.map((item) => ({
        shoppingListId: list.id,
        ingredientId: item.ingredientId,
        amount: item.amount,
        unit: item.unit,
        isManual: true,
      })),
    });
  }

  return NextResponse.json(list, { status: 201 });
}
```

- [ ] **Step 4: Tests laufen lassen — müssen PASS**

```bash
npm run test:integration -- __tests__/api/shopping.integration.test.ts
```

Expected: alle Tests grün.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/shopping/route.ts __tests__/api/shopping.integration.test.ts
git commit -m "feat: preserve today's manual shopping items across list regeneration"
```

---

### Task 3: Full Regression + Push

- [ ] **Step 1: Vollständige Regression**

```bash
npm run test:regression
```

Expected: alle Unit-, Integration- und E2E-Tests grün.

- [ ] **Step 2: Push**

```bash
git push
```
