# Recipe Images & Sonnet Upgrade Design

**Goal:** Rezepte aus allen Quellen (Foto-Scan, URL-Import, PDF-Import) erhalten automatisch ein Bild wenn möglich. Alle AI-Funktionen werden auf `claude-sonnet-4-6` upgradet, die Handschrift-Erkennung bekommt einen verbesserten Prompt.

**Architecture:** Zwei unabhängige Features. Das Bild-Feature verteilt sich auf drei Stellen: `recipe-scraper.ts` (og:image), `scan/page.tsx` + `ai.ts` (hasPhoto-Flag), und `import/pdf/route.ts` + `ai.ts` (pdfjs Bildextraktion). Das Model-Upgrade ist ein reiner Find-Replace in `ai.ts`.

**Tech Stack:** Next.js App Router, TypeScript, Prisma, Anthropic Claude Sonnet 4.6, pdfjs-dist, Cloudflare R2

---

## Feature 1: Rezept-Bilder

### Datenmodell

Keine Schema-Änderung nötig. `Recipe.imageUrl String?` existiert bereits.

---

### 1a — URL-Import: Externe Bilder anzeigen (Bug-Fix)

**Problem:** `next.config.ts` erlaubt nur `*.r2.dev` als Bildquelle. Externe URLs (chefkoch.de, allrecipes.com etc.) werden von `<Image>` stillschweigend geblockt.

**Fix:** Wildcard zu `remotePatterns` in `next.config.ts` hinzufügen:

```ts
{ protocol: "https" as const, hostname: "**" }
```

Damit können alle HTTPS-Bildquellen geladen werden. Die bestehenden R2-Einträge bleiben unverändert.

---

### 1b — URL-Import: og:image Fallback

**Problem:** Wenn eine Website kein JSON-LD `image`-Feld hat (z.B. Blogs ohne strukturierte Daten), bleibt `imageUrl` leer, obwohl die Seite ein `og:image` Meta-Tag hat.

**Fix:** In `src/lib/recipe-scraper.ts`, in `scrapeRecipesFromUrl()`, wird vor dem Aufruf von `extractRecipesFromHtml()` / `extractRecipesWithAI()` ein `og:image` aus dem rohen HTML extrahiert:

```ts
function extractOgImage(html: string): string | undefined {
  const m = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
             ?? html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  const url = m?.[1]?.trim();
  return url?.startsWith("http") ? url : undefined;
}
```

Dieses `ogImage` wird nach der Rezept-Extraktion als Fallback in jedes zurückgegebene Rezept eingefügt, das noch kein `imageUrl` hat:

```ts
for (const recipe of recipes) {
  if (!recipe.imageUrl && ogImage) recipe.imageUrl = ogImage;
}
```

---

### 1c — Foto-Scan: Foto-Erkennung + R2-Upload

**Problem:** Ein gescanntes Rezeptfoto enthält oft ein Bild des Gerichts (z.B. Kochbuchseite). Das Foto selbst taugt nicht als Rezeptbild (zu viel Papier/Text sichtbar) — aber wenn ein Gericht sichtbar ist, ist das Originalfoto besser als kein Bild.

**Änderung in `src/lib/ai.ts` — `scanRecipeFromImage`:**  
Das JSON-Schema im Prompt bekommt ein zusätzliches optionales Feld:

```
"hasPhoto": boolean  // true wenn ein Foto des fertigen Gerichts sichtbar ist
```

Claude setzt `hasPhoto: true` wenn auf dem Scan ein Foto des zubereiteten Gerichts erkennbar ist (kein Rezepttext, keine leere Papierseite).

**Änderung in `src/app/[locale]/recipes/scan/page.tsx`:**  
Nach dem Scan-Response: wenn `recipe.hasPhoto === true`, wird das originale `file` (das der User bereits im Browser hat) zu R2 hochgeladen (`uploadImageToR2`). Die resultierende URL wird als `imageUrl` in den `RecipeForm`-Initial-Wert gesetzt.

Wenn `hasPhoto === false` oder R2-Upload scheitert: kein `imageUrl` gesetzt.

**Typ-Erweiterung:**

```ts
export type GeneratedRecipe = {
  // ... bestehende Felder ...
  hasPhoto?: boolean;
};
```

---

### 1d — PDF-Import: Eingebettete Bilder extrahieren

**Problem:** PDF-Import gibt kein Bild zurück, obwohl viele Rezept-PDFs Food-Fotos enthalten.

**Ansatz:** `pdfjs-dist` kann eingebettete Bilder aus dem PDF-Datenstrom lesen (kein Seiten-Rendering nötig). Wir extrahieren das erste/größte Bild und laden es zu R2 hoch.

**Neue Hilfsfunktion in `src/lib/pdf-images.ts`:**

```ts
export async function extractFirstImageFromPdf(
  buffer: ArrayBuffer
): Promise<Buffer | null>
```

Verwendet `pdfjs-dist` (legacy build, kein Worker) via dynamischem Import: `PDFDocumentProxy.getPage()` → `getOperatorList()` → sucht nach `OPS.paintImageXObject` → dekodiert das erste gefundene Bild als JPEG/PNG-Buffer. `GlobalWorkerOptions.workerSrc = ""` deaktiviert den Worker für Server-seitigen Einsatz ohne Browser-APIs.

Fallback: Wenn kein eingebettetes Bild gefunden → `null` zurückgeben.

**Änderung in `src/app/api/recipes/import/pdf/route.ts`:**  
Nach der Text-Extraktion wird `extractFirstImageFromPdf` aufgerufen. Bei Erfolg wird das Bild über `/api/upload` (bestehende R2-Upload-Logik) hochgeladen. Die `publicUrl` wird als `imageUrl` an alle extrahierten Rezepte angehängt.

Fehler beim Bildextrakt werden nur geloggt — die Rezept-Extraktion schlägt nie fehl wegen eines fehlenden Bildes.

---

## Feature 2: Sonnet-Upgrade + Handschrift-Prompt

### 2a — Modell-Upgrade

Alle 5 Modell-Strings in `src/lib/ai.ts` → `claude-sonnet-4-6`:

| Funktion | Bisher | Neu |
|---|---|---|
| `generateRecipe` | claude-sonnet-4-5 | claude-sonnet-4-6 |
| `scanRecipeFromImage` | claude-sonnet-4-5 | claude-sonnet-4-6 |
| `aggregateShoppingIngredients` | claude-sonnet-4-5 | claude-sonnet-4-6 |
| `extractShoppingItemsWithAI` | claude-haiku-4-5-20251001 | claude-sonnet-4-6 |
| `extractRecipesWithAI` | claude-haiku-4-5-20251001 | claude-sonnet-4-6 |

---

### 2b — Verbesserter Handschrift-Prompt

Der Prompt für `extractShoppingItemsWithAI` wird erweitert um:

- Expliziten Hinweis auf Handschrift: *"This is a handwritten shopping list — handwriting may be imperfect, interpret charitably"*
- Deutsche Abkürzungen: `Fl.` = Flasche, `Pkg.` / `Pck.` = Packung, `Stk.` / `St.` = Stück, `EL` = Esslöffel, `TL` = Teelöffel, `Gl.` = Glas, `Bch.` = Becher
- Bruchzahlen: `½`, `¼`, `¾` sollen korrekt als 0.5, 0.25, 0.75 erkannt werden
- Durchgestrichene Items sollen ignoriert werden
- Prefill-Trick: Assistant-Antwort mit `[` beginnen für robusteres JSON

---

## Tests

**Unit-Tests** (`__tests__/lib/recipe-scraper.test.ts`):
- `extractOgImage` — Meta-Tag mit property vor content ✓
- `extractOgImage` — Meta-Tag mit content vor property ✓
- `extractOgImage` — kein og:image → undefined ✓
- og:image wird als Fallback in Rezept ohne imageUrl eingesetzt ✓

**Integration-Tests** (`__tests__/api/recipes-import-preview.integration.test.ts`):
- og:image wird aus HTML extrahiert und in Rezept gesetzt ✓

**Integration-Tests** (`__tests__/api/pdf-import.integration.test.ts`):
- PDF mit eingebettetem Bild → imageUrl gesetzt ✓
- PDF ohne Bild → imageUrl nicht gesetzt, Rezept trotzdem OK ✓

**Unit-Tests** (`__tests__/lib/pdf-images.test.ts`):
- `extractFirstImageFromPdf` — PDF mit Bild → Buffer zurück ✓
- `extractFirstImageFromPdf` — PDF ohne Bild → null ✓

**E2E-Tests** (`e2e/recipe-scan.spec.ts`):
- Foto mit sichtbarem Gericht → `hasPhoto: true` → imageUrl gesetzt nach Speichern ✓

---

## File Map

| Datei | Aktion | Zweck |
|---|---|---|
| `next.config.ts` | Ändern | Wildcard-Domain für externe Bilder |
| `src/lib/recipe-scraper.ts` | Ändern | `extractOgImage` + Fallback in `scrapeRecipesFromUrl` |
| `src/lib/pdf-images.ts` | Erstellen | `extractFirstImageFromPdf` mit pdfjs-dist |
| `src/lib/ai.ts` | Ändern | 5× Modell-String → `claude-sonnet-4-6`; `hasPhoto` in `GeneratedRecipe`; verbesserter Handschrift-Prompt |
| `src/app/[locale]/recipes/scan/page.tsx` | Ändern | R2-Upload nur wenn `hasPhoto: true` |
| `src/app/api/recipes/import/pdf/route.ts` | Ändern | `extractFirstImageFromPdf` aufrufen + R2-Upload |
| `__tests__/lib/recipe-scraper.test.ts` | Ändern | `extractOgImage` Unit-Tests |
| `__tests__/lib/pdf-images.test.ts` | Erstellen | Unit-Tests für PDF-Bildextraktion |
| `__tests__/api/recipes-import-preview.integration.test.ts` | Ändern | og:image Integration-Test |
| `e2e/recipe-scan.spec.ts` | Erstellen | E2E für hasPhoto-Flow |
