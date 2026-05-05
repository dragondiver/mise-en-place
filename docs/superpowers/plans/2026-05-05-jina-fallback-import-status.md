# Jina Fallback + Import-Status Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jina Reader als letzter Fallback wenn direkter URL-Fetch + KI-Extraktion fehlschlagen. Import-Preview zeigt Jina-Banner und "Kein Bild"-Chip.

**Architecture:** `scrapeRecipesFromUrl` gibt neu `ScrapeResult = { recipes, via }` zurück. Jina-Fallback sitzt am Ende des Error-Pfads. API-Route leitet `via` weiter. UI rendert Banner + Chip konditionell.

**Tech Stack:** Next.js App Router, TypeScript, Jina Reader API (kein Auth), next-intl, Vitest

---

## File Map

| Datei | Aktion | Zweck |
|-------|--------|-------|
| `src/lib/recipe-scraper.ts` | Ändern | `ScrapeResult`-Typ, Jina-Fallback, Bildextraktion aus Markdown |
| `src/app/api/recipes/import/preview/route.ts` | Ändern | `via` im Response weitergeben |
| `src/app/[locale]/recipes/import/page.tsx` | Ändern | Jina-Banner + "Kein Bild"-Chip |
| `messages/de.json` | Ändern | `importViaJina`, `importNoImage` |
| `messages/en.json` | Ändern | `importViaJina`, `importNoImage` |
| `__tests__/lib/recipe-scraper.test.ts` | Ändern | Tests für `via`-Rückgabe |
| `__tests__/api/recipes-import-preview.integration.test.ts` | Ändern | `via` im Response-Body |

---

### Task 1: `ScrapeResult`-Typ + Jina-Fallback in `recipe-scraper.ts`

**Files:**
- Modify: `src/lib/recipe-scraper.ts`
- Modify: `__tests__/lib/recipe-scraper.test.ts`

- [ ] **Step 1: Failing tests schreiben**

In `__tests__/lib/recipe-scraper.test.ts` nach den bestehenden Tests hinzufügen:

```ts
import { scrapeRecipesFromUrl } from "@/lib/recipe-scraper";

describe("scrapeRecipesFromUrl — ScrapeResult", () => {
  it("gibt via: direct zurück bei erfolgreichem Direktzugriff", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(`<html><head><script type="application/ld+json">${JSON.stringify({
        "@type": "Recipe", "name": "Test", "recipeIngredient": ["1 Ei"], "recipeInstructions": ["Kochen."]
      })}</script></head></html>`, { status: 200 })
    );
    vi.stubGlobal("fetch", mockFetch);
    const result = await scrapeRecipesFromUrl("https://example.com/rezept");
    expect(result.via).toBe("direct");
    expect(result.recipes[0].title).toBe("Test");
    vi.unstubAllGlobals();
  });

  it("gibt via: jina zurück wenn Jina-Fallback genutzt wurde", async () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(new Response("Blocked", { status: 403 })) // direkter Fetch schlägt fehl
      .mockResolvedValueOnce(new Response( // Jina liefert Markdown mit Rezept
        "# Kartoffelsuppe\n\n## Zutaten\n- 500g Kartoffeln\n\n## Zubereitung\n1. Kochen.",
        { status: 200 }
      ));
    vi.stubGlobal("fetch", mockFetch);
    vi.mock("@/lib/ai", () => ({
      extractRecipesWithAI: vi.fn()
        .mockResolvedValueOnce([]) // direkter Fallback schlägt fehl
        .mockResolvedValueOnce([{ title: "Kartoffelsuppe", ingredients: [{ name: "Kartoffeln", amount: 500, unit: "g" }], instructions: ["Kochen."] }]), // Jina-Fallback liefert Ergebnis
    }));
    const result = await scrapeRecipesFromUrl("https://example.com/rezept");
    expect(result.via).toBe("jina");
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });
});
```

- [ ] **Step 2: Tests ausführen — müssen scheitern**

```bash
cd /Users/florian/Development/railway && npm test -- __tests__/lib/recipe-scraper.test.ts 2>&1 | tail -15
```

Expected: FAIL — `scrapeRecipesFromUrl` gibt kein Objekt mit `via` zurück

- [ ] **Step 3: `ScrapeResult`-Typ + Jina-Fallback implementieren**

In `src/lib/recipe-scraper.ts`:

Neuen Export-Typ nach `ScrapedRecipe` hinzufügen:

```ts
export type ScrapeResult = {
  recipes: ScrapedRecipe[];
  via: "direct" | "jina";
};
```

Neue Hilfsfunktion für Jina-Bildextraktion vor `scrapeRecipesFromUrl`:

```ts
function extractImageFromMarkdown(markdown: string): string | undefined {
  const m = markdown.match(/!\[.*?\]\((https:\/\/[^)]+)\)/);
  return m?.[1];
}
```

`scrapeRecipesFromUrl` Rückgabetyp und Logik anpassen — komplette neue Version:

```ts
export async function scrapeRecipesFromUrl(url: string): Promise<ScrapeResult> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "Accept-Language": "de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7",
      "Accept-Encoding": "gzip, deflate, br",
      "Upgrade-Insecure-Requests": "1",
      "Cache-Control": "max-age=0",
      "Sec-Fetch-Site": "none",
      "Sec-Fetch-Mode": "navigate",
      "Sec-Fetch-User": "?1",
      "Sec-Fetch-Dest": "document",
    },
    signal: AbortSignal.timeout(10_000),
  });
  const html = await res.text().catch(() => "");
  const ogImage = extractOgImage(html);

  if (!res.ok) {
    const fromLd = extractRecipesFromHtml(html);
    if (fromLd.length > 0) {
      injectOgImage(fromLd, ogImage);
      return { recipes: fromLd, via: "direct" };
    }
    if (res.status >= 400 && res.status < 500 && html.length > 100) {
      const { extractRecipesWithAI } = await import("@/lib/ai");
      const fromAI = await extractRecipesWithAI(html).catch(() => []);
      if (fromAI.length > 0) {
        injectOgImage(fromAI, ogImage);
        return { recipes: fromAI, via: "direct" };
      }
    }
    // Jina-Fallback: letzter Versuch
    try {
      const jinaRes = await fetch(`https://r.jina.ai/${encodeURIComponent(url)}`, {
        headers: { "Accept": "text/markdown", "X-No-Cache": "true" },
        signal: AbortSignal.timeout(15_000),
      });
      if (jinaRes.ok) {
        const markdown = await jinaRes.text();
        const { extractRecipesWithAI } = await import("@/lib/ai");
        const fromJina = await extractRecipesWithAI(markdown).catch(() => []);
        if (fromJina.length > 0) {
          const jinaImage = extractImageFromMarkdown(markdown);
          injectOgImage(fromJina, jinaImage);
          return { recipes: fromJina, via: "jina" };
        }
      }
    } catch { /* Jina-Fehler ignorieren */ }
    const hint = res.status >= 400 && res.status < 500
      ? `Diese Website blockiert automatischen Zugriff (HTTP ${res.status}). Versuche eine andere Rezeptseite.`
      : `HTTP ${res.status}`;
    throw new Error(hint);
  }

  const fromLd = extractRecipesFromHtml(html);
  const hasUsableInstructions = fromLd.some((r) => r.instructions.length > 0);
  if (fromLd.length > 0 && hasUsableInstructions) {
    injectOgImage(fromLd, ogImage);
    return { recipes: fromLd, via: "direct" };
  }

  const { extractRecipesWithAI } = await import("@/lib/ai");
  const fromAI = await extractRecipesWithAI(html);
  injectOgImage(fromAI, ogImage);
  return { recipes: fromAI, via: "direct" };
}
```

- [ ] **Step 4: Tests ausführen**

```bash
cd /Users/florian/Development/railway && npm test -- __tests__/lib/recipe-scraper.test.ts 2>&1 | tail -15
```

Expected: alle PASS

- [ ] **Step 5: TypeScript**

```bash
cd /Users/florian/Development/railway && npx tsc --noEmit
```

Expected: Fehler in `preview/route.ts` da `scrapeRecipesFromUrl` jetzt `ScrapeResult` statt `ScrapedRecipe[]` zurückgibt — das wird in Task 2 behoben

- [ ] **Step 6: Commit**

```bash
git add src/lib/recipe-scraper.ts __tests__/lib/recipe-scraper.test.ts
git commit -m "feat: add Jina Reader fallback to URL scraper, return ScrapeResult with via"
```

---

### Task 2: API-Route + Übersetzungen + UI

**Files:**
- Modify: `src/app/api/recipes/import/preview/route.ts`
- Modify: `messages/de.json`
- Modify: `messages/en.json`
- Modify: `src/app/[locale]/recipes/import/page.tsx`
- Modify: `__tests__/api/recipes-import-preview.integration.test.ts`

- [ ] **Step 1: API-Route anpassen**

`src/app/api/recipes/import/preview/route.ts` — `via` weitergeben:

```ts
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorized, badRequest } from "@/lib/auth-helpers";
import { scrapeRecipesFromUrl } from "@/lib/recipe-scraper";
import { z } from "zod";

const schema = z.object({ url: z.string().url() });

export async function POST(req: NextRequest) {
  const user = await requireAuth();
  if (!user) return unauthorized();

  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) return badRequest("url must be a valid URL");

  try {
    const { recipes, via } = await scrapeRecipesFromUrl(parsed.data.url);
    return NextResponse.json({ recipes, via });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Fetch failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
```

- [ ] **Step 2: Übersetzungen hinzufügen**

In `messages/de.json` im `"recipe"`-Block nach `importPdfButton` hinzufügen:
```json
"importViaJina": "Direktzugriff blockiert — Rezept über Jina Reader importiert",
"importNoImage": "Kein Bild"
```

In `messages/en.json` im `"recipe"`-Block:
```json
"importViaJina": "Direct access blocked — recipe imported via Jina Reader",
"importNoImage": "No image"
```

- [ ] **Step 3: Import-UI anpassen**

In `src/app/[locale]/recipes/import/page.tsx`:

Zuerst den State für `via` hinzufügen — nach dem `urlRecipes`-State:
```ts
const [urlVia, setUrlVia] = useState<"direct" | "jina" | null>(null);
```

In `doUrlPreview`, nach `setUrlRecipes(data.recipes)`:
```ts
const data = await res.json() as { recipes: ScrapedRecipe[]; via?: "direct" | "jina" };
setUrlRecipes(data.recipes);
setUrlVia(data.via ?? "direct");
setUrlStatus("done");
```

Jina-Banner im URL-Tab-Bereich, direkt nach dem Error-Block und vor den RecipeCards:
```tsx
{urlVia === "jina" && (
  <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-800">
    <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4 mt-0.5 flex-shrink-0">
      <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
    </svg>
    {t("importViaJina")}
  </div>
)}
```

"Kein Bild"-Chip in `RecipeCards` — in der Rezept-Card-Komponente, im `<div className="flex-1 min-w-0">` nach dem Titel:
```tsx
{!recipe.imageUrl && (
  <span className="inline-block mt-1 text-xs text-stone-400 bg-stone-100 rounded-full px-2 py-0.5">
    {t("importNoImage")}
  </span>
)}
```

`RecipeCards` bekommt `t` als Prop — es ist bereits übergeben.

- [ ] **Step 4: Integration-Test anpassen**

In `__tests__/api/recipes-import-preview.integration.test.ts` im ersten Test nach der `title`-Assertion:
```ts
expect(data.via).toBe("direct");
```

Und `data`-Typ anpassen:
```ts
const data = await res.json() as { recipes: Array<{ title: string }>; via: string };
```

- [ ] **Step 5: TypeScript**

```bash
cd /Users/florian/Development/railway && npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 6: Integrationstests**

```bash
cd /Users/florian/Development/railway && npm run test:integration -- __tests__/api/recipes-import-preview.integration.test.ts 2>&1 | tail -15
```

Expected: alle PASS

- [ ] **Step 7: Commit**

```bash
git add src/app/api/recipes/import/preview/route.ts src/app/\[locale\]/recipes/import/page.tsx messages/de.json messages/en.json __tests__/api/recipes-import-preview.integration.test.ts
git commit -m "feat: show Jina banner and no-image chip in import preview UI"
```

---

### Task 3: Regression + Push

- [ ] **Step 1: Regression**

```bash
cd /Users/florian/Development/railway && npm run test:regression 2>&1 | tail -20
```

Expected: alle Tests grün

- [ ] **Step 2: Push**

```bash
git push
```
