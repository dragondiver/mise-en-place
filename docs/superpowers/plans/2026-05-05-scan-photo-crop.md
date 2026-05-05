# Scan Photo Crop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Claude liefert beim Rezept-Scan Koordinaten des Gericht-Fotos im Bild. Der Browser schneidet diesen Bereich aus (Canvas API) und lädt nur den Crop hoch. Kein Crop-Ergebnis oder zu kleines Ergebnis → kein Bild.

**Architecture:** Zwei Dateien. `ai.ts`: `photoRegion` in Typ + Validator + Prompt. `scan/page.tsx`: `cropImageToRegion`-Funktion + bedingte Upload-Logik.

**Tech Stack:** Next.js App Router, TypeScript, Canvas API (Browser), Cloudflare R2, Vitest

---

## File Map

| Datei | Aktion | Zweck |
|-------|--------|-------|
| `src/lib/ai.ts` | Ändern | `photoRegion` in `GeneratedRecipe`, `validateGeneratedRecipe`, `scanRecipeFromImage`-Prompt |
| `src/app/[locale]/recipes/scan/page.tsx` | Ändern | `cropImageToRegion`, bedingte Upload-Logik |
| `__tests__/lib/ai.test.ts` | Ändern | Unit-Tests für `photoRegion`-Durchleitung |

---

### Task 1: `photoRegion` in `ai.ts`

**Files:**
- Modify: `src/lib/ai.ts`
- Modify: `__tests__/lib/ai.test.ts`

- [ ] **Step 1: Failing tests schreiben**

In `__tests__/lib/ai.test.ts` nach den bestehenden `validateGeneratedRecipe`-Tests (oder am Ende der Datei):

```ts
describe("validateGeneratedRecipe — photoRegion", () => {
  const base = {
    title: "Test",
    description: "Beschreibung",
    servings: 2,
    prepTime: 10,
    cookTime: 20,
    instructions: ["Kochen."],
    ingredients: [{ name: "Ei", amount: 1, unit: "stueck", category: "Milchprodukte & Eier" }],
    tags: [],
  };

  it("gibt photoRegion durch wenn vorhanden und gültig", () => {
    const result = validateGeneratedRecipe({ ...base, photoRegion: { x: 10, y: 20, w: 50, h: 40 } });
    expect(result.photoRegion).toEqual({ x: 10, y: 20, w: 50, h: 40 });
  });

  it("gibt undefined zurück wenn photoRegion fehlt", () => {
    const result = validateGeneratedRecipe(base);
    expect(result.photoRegion).toBeUndefined();
  });

  it("gibt undefined zurück wenn photoRegion ungültig ist", () => {
    const result = validateGeneratedRecipe({ ...base, photoRegion: { x: "links", y: 0, w: 50, h: 40 } });
    expect(result.photoRegion).toBeUndefined();
  });
});
```

- [ ] **Step 2: Tests ausführen — müssen scheitern**

```bash
cd /Users/florian/Development/railway && npm test -- __tests__/lib/ai.test.ts 2>&1 | tail -15
```

Expected: FAIL — `validateGeneratedRecipe` gibt kein `photoRegion` zurück

- [ ] **Step 3: `GeneratedRecipe`-Typ erweitern**

In `src/lib/ai.ts`, den `GeneratedRecipe`-Typ (ab Zeile 23) um das neue Feld ergänzen:

```ts
export type GeneratedRecipe = {
  title: string;
  description: string;
  servings: number;
  prepTime: number;
  cookTime: number;
  instructions: string[];
  ingredients: {
    name: string;
    amount: number;
    unit: string;
    category: string;
  }[];
  tags: string[];
  hasPhoto?: boolean;
  photoRegion?: { x: number; y: number; w: number; h: number };
};
```

- [ ] **Step 4: `validateGeneratedRecipe` anpassen**

Im `return`-Statement von `validateGeneratedRecipe`, nach `hasPhoto`:

```ts
photoRegion: (
  d.photoRegion &&
  typeof (d.photoRegion as Record<string, unknown>).x === "number" &&
  typeof (d.photoRegion as Record<string, unknown>).y === "number" &&
  typeof (d.photoRegion as Record<string, unknown>).w === "number" &&
  typeof (d.photoRegion as Record<string, unknown>).h === "number"
) ? (d.photoRegion as { x: number; y: number; w: number; h: number }) : undefined,
```

- [ ] **Step 5: `scanRecipeFromImage`-Prompt anpassen**

Im Prompt-Text von `scanRecipeFromImage`, das JSON-Schema erweitern. Nach `"hasPhoto"`:

```
  "photoRegion": { "x": number, "y": number, "w": number, "h": number } (nur wenn hasPhoto true — Koordinaten des Gericht-Fotos in Prozent 0-100 des Originalbilds, x/y = linke obere Ecke, w/h = Breite/Höhe)
```

- [ ] **Step 6: Tests ausführen**

```bash
cd /Users/florian/Development/railway && npm test -- __tests__/lib/ai.test.ts 2>&1 | tail -15
```

Expected: alle PASS

- [ ] **Step 7: TypeScript**

```bash
cd /Users/florian/Development/railway && npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 8: Commit**

```bash
git add src/lib/ai.ts __tests__/lib/ai.test.ts
git commit -m "feat: add photoRegion to GeneratedRecipe for scan photo crop"
```

---

### Task 2: Canvas-Crop in `scan/page.tsx`

**Files:**
- Modify: `src/app/[locale]/recipes/scan/page.tsx`

Canvas-Logik läuft nur im Browser — kein Unit-Test möglich. Die Logik ist aber minimal und gut lesbar.

- [ ] **Step 1: `cropImageToRegion`-Funktion hinzufügen**

In `src/app/[locale]/recipes/scan/page.tsx`, nach der `uploadImageToR2`-Funktion (nach Zeile 33) einfügen:

```ts
async function cropImageToRegion(
  file: File,
  region: { x: number; y: number; w: number; h: number }
): Promise<File | null> {
  try {
    const img = await createImageBitmap(file);
    const cropX = Math.round((region.x / 100) * img.width);
    const cropY = Math.round((region.y / 100) * img.height);
    const cropW = Math.round((region.w / 100) * img.width);
    const cropH = Math.round((region.h / 100) * img.height);
    img.close();

    if (cropW < 100 || cropH < 100) return null;

    const canvas = document.createElement("canvas");
    canvas.width = cropW;
    canvas.height = cropH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const imgForDraw = await createImageBitmap(file);
    ctx.drawImage(imgForDraw, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
    imgForDraw.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85)
    );
    if (!blob) return null;

    return new File([blob], "recipe-photo.jpg", { type: "image/jpeg" });
  } catch {
    return null;
  }
}
```

- [ ] **Step 2: Upload-Logik in `handleFileSelect` anpassen**

Aktuell (Zeile ~85):
```ts
const imageUrl = recipe.hasPhoto === true ? await uploadImageToR2(file) : null;
```

Ersetzen durch:
```ts
let imageUrl: string | null = null;
if (recipe.hasPhoto === true && recipe.photoRegion) {
  const cropped = await cropImageToRegion(file, recipe.photoRegion);
  if (cropped) imageUrl = await uploadImageToR2(cropped);
}
```

- [ ] **Step 3: TypeScript**

```bash
cd /Users/florian/Development/railway && npx tsc --noEmit
```

Expected: keine Fehler

- [ ] **Step 4: Commit**

```bash
git add "src/app/[locale]/recipes/scan/page.tsx"
git commit -m "feat: crop food photo region before R2 upload in recipe scan"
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
