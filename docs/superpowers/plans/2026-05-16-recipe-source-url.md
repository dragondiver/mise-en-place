# Recipe Source URL Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Speichere die Originalquelle eines Rezepts (Web-URL, PDF in R2, Freitext) und zeige sie auf der Detailseite als Link an.

**Architecture:** `sourceUrl String?` auf `Recipe`. Beim URL-Import schickt die Import-Seite die gescrapte URL mit. Beim PDF-Import lädt der `/api/recipes/import/pdf`-Handler das PDF zusätzlich in R2 hoch und gibt die URL zurück. `RecipeForm` bekommt ein optionales "Quelle"-Freitextfeld. Die Detailseite zeigt den Link wenn vorhanden. `sourceUrl` ist nur bei Erstellung setzbar (nicht in `updateRecipeSchema`).

**Tech Stack:** Next.js App Router, Prisma, PostgreSQL, Zod, Cloudflare R2 (via `/api/upload`), Vitest

---

## File Map

| File | Action |
|------|--------|
| `prisma/schema.prisma` | `sourceUrl String?` zu `Recipe` hinzufügen |
| `prisma/migrations/…` | Migration via `prisma migrate dev` |
| `src/lib/validators.ts` | `sourceUrl` zu `createRecipeSchema`; aus `updateRecipeSchema` via `.omit()` ausschließen |
| `src/app/api/recipes/import/pdf/route.ts` | PDF in R2 hochladen, `sourceUrl` in Response |
| `src/app/[locale]/recipes/import/page.tsx` | `pdfSourceUrl` State; `sourceUrl` beim Speichern mitschicken |
| `src/components/RecipeForm.tsx` | `sourceUrl` zu `RecipeData`; optionales Textfeld vor Submit |
| `src/app/[locale]/recipes/[id]/page.tsx` | `sourceUrl` in `RecipeDetail`-Typ; Link in Metazeile |
| `__tests__/api/recipe-source-url.integration.test.ts` | Integration Tests |

---

### Task 1: Schema + Validator + Migration

**Files:**
- Modify: `prisma/schema.prisma`
- Modify: `src/lib/validators.ts`

- [ ] **Step 1: Schema bearbeiten**

In `prisma/schema.prisma`, nach `rating Int?` (Zeile 130) einfügen:

```prisma
  rating       Int?
  sourceUrl    String?
  caloriesPerServing     Decimal?
```

- [ ] **Step 2: Migration erstellen**

```bash
cd /Users/florian/Development/railway
node -e "
const {config} = require('dotenv');
config({path: '.env.test.local'});
config({path: '.env.test'});
config({path: '.env'});
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const {execSync} = require('child_process');
execSync('npx prisma migrate dev --name add_source_url_to_recipe', {stdio: 'inherit', env: process.env});
"
```

Expected: `Your database is now in sync with your schema.`

- [ ] **Step 3: Validator anpassen**

In `src/lib/validators.ts`:

**In `createRecipeSchema`** nach `imageUrl` hinzufügen:

```typescript
  imageUrl: z.string().url().optional(),
  sourceUrl: z.string().optional(),
  source: z.enum(["manual", "ai_generated", "scanned", "imported"]).default("manual"),
```

**`updateRecipeSchema` anpassen** — `sourceUrl` muss beim Update ignoriert werden. Aktuelle Zeile:

```typescript
export const updateRecipeSchema = createRecipeSchema.partial().extend({
  rating: z.number().int().min(1).max(5).nullable().optional(),
});
```

Ändern zu:

```typescript
export const updateRecipeSchema = createRecipeSchema.omit({ sourceUrl: true }).partial().extend({
  rating: z.number().int().min(1).max(5).nullable().optional(),
});
```

- [ ] **Step 4: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler.

- [ ] **Step 5: Commit**

```bash
git add prisma/ src/lib/validators.ts
git commit -m "feat: add sourceUrl to Recipe schema and validators"
```

---

### Task 2: PDF-Route — PDF in R2 hochladen + sourceUrl zurückgeben

**Files:**
- Modify: `src/app/api/recipes/import/pdf/route.ts`

Der Handler verarbeitet das PDF aktuell nur im Speicher. Die Datei selbst landet nie in R2. Wir laden sie zusätzlich hoch und geben die `publicUrl` als `sourceUrl` zurück.

- [ ] **Step 1: Failing Test schreiben**

Erstelle `__tests__/api/recipe-source-url.integration.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "u1", email: "t@t.com", familyId: "f1", name: "T", locale: "de" }),
  requireFamily: vi.fn().mockResolvedValue({ id: "u1", email: "t@t.com", familyId: "f1", name: "T", locale: "de" }),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));

vi.mock("unpdf", () => ({
  getDocumentProxy: vi.fn().mockResolvedValue({}),
  extractText: vi.fn().mockResolvedValue({ text: "Zutaten: 200g Mehl\nZubereitung: Alles mischen." }),
}));

vi.mock("@/lib/ai", () => ({
  extractRecipesWithAI: vi.fn().mockResolvedValue([
    { title: "Test PDF Rezept", ingredients: [{ name: "Mehl", amount: 200, unit: "g" }], instructions: ["Alles mischen."] },
  ]),
  estimateNutrition: vi.fn().mockResolvedValue(null),
  normalizeIngredientNames: vi.fn().mockResolvedValue([]),
}));

// Mock fetch for /api/upload and R2 PUT
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

// Mock pdf-images (non-fatal, returns null)
vi.mock("@/lib/pdf-images", () => ({
  extractFirstImageFromPdf: vi.fn().mockResolvedValue(null),
}));

describe("POST /api/recipes/import/pdf — sourceUrl", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    // Mock /api/upload returning signed URL
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ signedUrl: "https://r2.example.com/signed", publicUrl: "https://r2.example.com/file.pdf" }),
    } as Response);
    // Mock R2 PUT
    mockFetch.mockResolvedValueOnce({ ok: true } as Response);
  });

  it("returns sourceUrl in response", async () => {
    const { POST } = await import("@/app/api/recipes/import/pdf/route");

    const pdfContent = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // %PDF
    const file = new File([pdfContent], "rezept.pdf", { type: "application/pdf" });
    const form = new FormData();
    form.append("file", file);

    const req = new NextRequest("http://localhost/api/recipes/import/pdf", {
      method: "POST",
      body: form,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json() as { recipes: unknown[]; sourceUrl?: string };
    expect(body.sourceUrl).toBe("https://r2.example.com/file.pdf");
    expect(body.recipes).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Tests laufen lassen — müssen FAIL**

```bash
npm run test:integration -- __tests__/api/recipe-source-url.integration.test.ts
```

Expected: FAIL (kein `sourceUrl` in Response).

- [ ] **Step 3: PDF-Route implementieren**

In `src/app/api/recipes/import/pdf/route.ts`, vor `return NextResponse.json({ recipes })` am Ende:

**Vorher** (letzter Block):
```typescript
    return NextResponse.json({ recipes });
```

**Nachher** — PDF in R2 hochladen und `sourceUrl` zurückgeben:

```typescript
    // Upload PDF to R2 so user can view the original
    let pdfSourceUrl: string | undefined;
    try {
      const uploadRes = await fetch(new URL("/api/upload", req.url).toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentType: "application/pdf", fileSize: file.size }),
      });
      if (uploadRes.ok) {
        const { signedUrl, publicUrl } = await uploadRes.json() as { signedUrl: string; publicUrl: string };
        const pdfBuffer = await file.arrayBuffer();
        const putRes = await fetch(signedUrl, {
          method: "PUT",
          body: pdfBuffer,
          headers: { "Content-Type": "application/pdf" },
        });
        if (putRes.ok) pdfSourceUrl = publicUrl;
      }
    } catch (uploadErr) {
      console.error("PDF source upload failed (non-fatal):", uploadErr);
    }

    return NextResponse.json({ recipes, sourceUrl: pdfSourceUrl });
```

**Achtung:** `file.arrayBuffer()` kann nach `extractText` bereits gelesen worden sein. Prüfe ob `buffer` noch im Scope ist (der Buffer wird bereits als `const buffer = await file.arrayBuffer()` weiter oben deklariert — nutze diesen statt nochmals `file.arrayBuffer()` aufzurufen):

```typescript
        const putRes = await fetch(signedUrl, {
          method: "PUT",
          body: buffer,  // bereits oben deklariert: const buffer = await file.arrayBuffer()
          headers: { "Content-Type": "application/pdf" },
        });
```

- [ ] **Step 4: Tests laufen lassen — müssen PASS**

```bash
npm run test:integration -- __tests__/api/recipe-source-url.integration.test.ts
```

Expected: alle Tests grün.

- [ ] **Step 5: Commit**

```bash
git add "src/app/api/recipes/import/pdf/route.ts" __tests__/api/recipe-source-url.integration.test.ts
git commit -m "feat: upload PDF to R2 and return sourceUrl from pdf import route"
```

---

### Task 3: Import-Seite — sourceUrl beim Speichern mitschicken

**Files:**
- Modify: `src/app/[locale]/recipes/import/page.tsx`

- [ ] **Step 1: Failing Test schreiben**

Füge in `__tests__/api/recipe-source-url.integration.test.ts` einen neuen describe-Block hinzu. Da wir nur Frontend-Logik testen, machen wir das als E2E-Test — skip diesen Schritt, da die Import-Seite Client-only ist und der Wert nur im POST-Body landet. Der Test kommt im nächsten Task beim Integration-Test für POST `/api/recipes` mit `sourceUrl`.

- [ ] **Step 2: `pdfSourceUrl` State und doPdfUpload anpassen**

In `src/app/[locale]/recipes/import/page.tsx`:

**Nach `const [importError, setImportError] = useState("")`** hinzufügen:

```typescript
  const [pdfSourceUrl, setPdfSourceUrl] = useState<string | undefined>(undefined);
```

**In `doPdfUpload`**, die Response-Type-Annotation und den setState anpassen:

Vorher (Zeile 145-147):
```typescript
    const data = await res.json() as { recipes: ScrapedRecipe[] };
    setPdfRecipes(data.recipes);
    setPdfStatus("done");
```

Nachher:
```typescript
    const data = await res.json() as { recipes: ScrapedRecipe[]; sourceUrl?: string };
    setPdfRecipes(data.recipes);
    setPdfSourceUrl(data.sourceUrl);
    setPdfStatus("done");
```

**In `handleImport`**, `sourceUrl` zum Body hinzufügen:

Vorher (nach `language: "de"`):
```typescript
      source: "imported" as const,
      language: "de",
    };
```

Nachher:
```typescript
      source: "imported" as const,
      language: "de",
      sourceUrl: tab === "url" ? url : pdfSourceUrl,
    };
```

- [ ] **Step 3: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler.

- [ ] **Step 4: Commit**

```bash
git add "src/app/[locale]/recipes/import/page.tsx"
git commit -m "feat: pass sourceUrl when saving imported recipe"
```

---

### Task 4: RecipeForm — optionales Quelle-Feld

**Files:**
- Modify: `src/components/RecipeForm.tsx`

- [ ] **Step 1: `sourceUrl` zu `RecipeData` und `defaultData` hinzufügen**

In `src/components/RecipeForm.tsx`:

**`RecipeData` type** (nach `imageUrl`):
```typescript
type RecipeData = {
  title: string;
  description: string;
  servings: number;
  prepTime: number;
  cookTime: number;
  instructions: string[];
  tags: string[];
  ingredients: IngredientRow[];
  imageUrl?: string;
  sourceUrl?: string;
  source?: RecipeSource;
};
```

**`defaultData`** bleibt unverändert (`sourceUrl` ist optional, kein Default nötig).

- [ ] **Step 2: Textfeld im JSX hinzufügen**

Nach dem `InstructionEditor`-Block (Zeile 265), vor dem Submit-Button-Block:

```tsx
      <div>
        <label className="block text-sm font-medium mb-1">{t("sourceUrl")}</label>
        <input
          type="text"
          value={data.sourceUrl ?? ""}
          onChange={(e) => update("sourceUrl", e.target.value || undefined)}
          placeholder={t("sourceUrlPlaceholder")}
          className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-transparent"
        />
      </div>
```

- [ ] **Step 3: Translations hinzufügen**

In `messages/de.json`, im `"recipe"`-Objekt hinzufügen:

```json
"sourceUrl": "Quelle (optional)",
"sourceUrlPlaceholder": "https://... oder z.B. Kochbuch \"Ottolenghi Simple\" S. 42"
```

In `messages/en.json`:

```json
"sourceUrl": "Source (optional)",
"sourceUrlPlaceholder": "https://... or e.g. Cookbook \"Ottolenghi Simple\" p. 42"
```

- [ ] **Step 4: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler.

- [ ] **Step 5: Commit**

```bash
git add src/components/RecipeForm.tsx messages/de.json messages/en.json
git commit -m "feat: add optional source URL field to recipe form"
```

---

### Task 5: Detail-Seite — Originalquelle-Link + Integration Tests

**Files:**
- Modify: `src/app/[locale]/recipes/[id]/page.tsx`
- Modify: `__tests__/api/recipe-source-url.integration.test.ts`

- [ ] **Step 1: Failing Integration Tests schreiben**

In `__tests__/api/recipe-source-url.integration.test.ts`, vor dem letzten `});` am Ende des Tests (nach dem PDF-describe-Block) **einen neuen describe-Block anhängen**. Dafür müssen am Anfang der Datei folgende Imports ergänzt werden:

```typescript
import { createTestPrisma, seedTestFamily, cleanupTestFamily, makeRequest, type TestContext } from "../helpers/integration";
import { prisma as testPrisma } from "@/lib/prisma";
```

Warte — der Prisma-Mock überschreibt das Modul global. Besser: nutze einen separaten describe-Block mit eigenem Setup, der **vor** dem PDF-describe-Block kommt und kein `fetch`-Mock benötigt. Da der POST `/api/recipes` keinen externen Fetch macht (nur DB + AI), können wir den AI-Mock wiederverwenden.

Füge **am Ende der Datei** (nach dem PDF describe-Block, aber vor dem letzten `}`) hinzu:

```typescript
describe("POST /api/recipes — sourceUrl stored", () => {
  // Uses the existing mocks (auth, prisma via DATABASE_URL, ai)
  let ctx: TestContext;

  beforeAll(async () => {
    // Reset fetch mock — POST /api/recipes doesn't need fetch
    mockFetch.mockReset();
    ctx = await seedTestFamily(testPrisma);
    const { requireFamily } = await import("@/lib/auth-helpers");
    vi.mocked(requireFamily).mockResolvedValue(ctx.user);
  });

  afterAll(async () => {
    await cleanupTestFamily(testPrisma, ctx.familyId);
  });

  it("stores sourceUrl when provided", async () => {
    const { POST } = await import("@/app/api/recipes/route");
    const req = makeRequest("POST", "/api/recipes", {
      title: "Quellenrezept",
      servings: 2,
      instructions: ["Kochen"],
      ingredients: [{ name: "Wasser", amount: 1, unit: "l", category: "Sonstiges" }],
      sourceUrl: "https://example.com/rezept",
    });
    const res = await POST(req as any);
    expect(res.status).toBe(201);
    const body = await res.json() as { id: string; sourceUrl?: string };
    expect(body.sourceUrl).toBe("https://example.com/rezept");
  });

  it("sourceUrl is null when not provided", async () => {
    const { POST } = await import("@/app/api/recipes/route");
    const req = makeRequest("POST", "/api/recipes", {
      title: "Ohne Quelle",
      servings: 2,
      instructions: ["Kochen"],
      ingredients: [{ name: "Wasser", amount: 1, unit: "l", category: "Sonstiges" }],
    });
    const res = await POST(req as any);
    const body = await res.json() as { id: string; sourceUrl?: string | null };
    expect(body.sourceUrl ?? null).toBeNull();
  });

  it("sourceUrl cannot be overwritten via PUT", async () => {
    const { PUT } = await import("@/app/api/recipes/[id]/route");
    // First create recipe with sourceUrl
    const { POST } = await import("@/app/api/recipes/route");
    const createRes = await POST(makeRequest("POST", "/api/recipes", {
      title: "Mit Quelle",
      servings: 2,
      instructions: ["Kochen"],
      ingredients: [{ name: "Wasser", amount: 1, unit: "l", category: "Sonstiges" }],
      sourceUrl: "https://original.com",
    }) as any);
    const { id } = await createRes.json() as { id: string };

    // Try to update sourceUrl via PUT
    const putRes = await PUT(makeRequest("PUT", `/api/recipes/${id}`, {
      sourceUrl: "https://hacked.com",
    }) as any, { params: Promise.resolve({ id }) });
    expect(putRes.status).toBe(200);

    // Verify sourceUrl is unchanged
    const recipe = await testPrisma.recipe.findUnique({ where: { id } });
    expect(recipe?.sourceUrl).toBe("https://original.com");
  });
});
```

- [ ] **Step 2: Tests laufen lassen — müssen FAIL**

```bash
npm run test:integration -- __tests__/api/recipe-source-url.integration.test.ts
```

Expected: Die neuen Tests schlagen fehl weil `sourceUrl` noch nicht im Schema ist (oder wenn Task 1 schon gemacht: weil `sourceUrl` nicht in der Response).

- [ ] **Step 3: `RecipeDetail`-Typ erweitern**

In `src/app/[locale]/recipes/[id]/page.tsx`, im `RecipeDetail`-Typ nach `fiberPerServing: string | null` hinzufügen:

```typescript
  fiberPerServing: string | null;
  rating: number | null;
  sourceUrl: string | null;
  notes: {
```

- [ ] **Step 4: Link in der Metazeile hinzufügen**

In der Detailseite, im JSX-Block mit Kochzeiten (`<div className="flex flex-wrap gap-4 text-sm text-stone-400">`), nach den Zeitangaben:

```tsx
      <div className="flex flex-wrap gap-4 text-sm text-stone-400">
        {recipe.prepTime && (
          <span>
            {t("prepTime")}: {recipe.prepTime} {t("minutes")}
          </span>
        )}
        {recipe.cookTime && (
          <span>
            {t("cookTime")}: {recipe.cookTime} {t("minutes")}
          </span>
        )}
        {recipe.sourceUrl && (
          <a
            href={recipe.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-amber-600 hover:text-amber-700 transition-colors"
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5">
              <path fillRule="evenodd" d="M4.25 5.5a.75.75 0 00-.75.75v8.5c0 .414.336.75.75.75h8.5a.75.75 0 00.75-.75v-4a.75.75 0 011.5 0v4A2.25 2.25 0 0112.75 17h-8.5A2.25 2.25 0 012 14.75v-8.5A2.25 2.25 0 014.25 4h5a.75.75 0 010 1.5h-5z" clipRule="evenodd" />
              <path fillRule="evenodd" d="M6.194 12.753a.75.75 0 001.06.053L16.5 4.44v2.81a.75.75 0 001.5 0v-4.5a.75.75 0 00-.75-.75h-4.5a.75.75 0 000 1.5h2.553l-9.056 8.194a.75.75 0 00-.053 1.06z" clipRule="evenodd" />
            </svg>
            {t("sourceUrlLabel")}
          </a>
        )}
      </div>
```

- [ ] **Step 5: Translation für Link-Label**

In `messages/de.json`:
```json
"sourceUrlLabel": "Originalquelle"
```

In `messages/en.json`:
```json
"sourceUrlLabel": "Original source"
```

- [ ] **Step 6: Tests laufen lassen — müssen PASS**

```bash
npm run test:integration -- __tests__/api/recipe-source-url.integration.test.ts
```

Expected: alle Tests grün.

- [ ] **Step 7: TypeScript-Check**

```bash
npx tsc --noEmit
```

Expected: keine Fehler.

- [ ] **Step 8: Commit**

```bash
git add "src/app/[locale]/recipes/[id]/page.tsx" messages/de.json messages/en.json __tests__/api/recipe-source-url.integration.test.ts
git commit -m "feat: show source URL link on recipe detail page"
```

---

### Task 6: Full Regression + Push

- [ ] **Step 1: Vollständige Regression**

```bash
cd /Users/florian/Development/railway
npm run test:regression
```

Expected: alle Unit-, Integration- und E2E-Tests grün.

- [ ] **Step 2: Push**

```bash
git push
```

---

## Verification

1. `npm run test:regression` — alle Suites grün
2. Integration Tests: `sourceUrl` wird gespeichert, ist null wenn nicht angegeben, wird via PUT nicht überschrieben
3. Manueller Smoke Test: Rezept via URL importieren → Detailseite zeigt "Originalquelle"-Link → Klick öffnet Original-Website in neuem Tab
4. Manueller Smoke Test: Rezept via PDF importieren → Link öffnet PDF in neuem Browser-Tab
5. Manueller Smoke Test: Neues Rezept erstellen → Quelle-Feld ausfüllen → Detailseite zeigt Link
6. Manueller Smoke Test: Rezept ohne Quelle → kein Link sichtbar
