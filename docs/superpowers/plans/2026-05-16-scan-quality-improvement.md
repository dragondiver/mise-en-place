# Foto-Scan Qualität Improvement Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Verbessere den `scanRecipeFromImage`-Prompt so dass extrahierte Rezepte vollständig und in der richtigen Koch-Reihenfolge sind — nachkochbar ohne Nacharbeit.

**Architecture:** Einzige Änderung ist der Prompt-Text und `max_tokens` in `src/lib/ai.ts` → `scanRecipeFromImage`. Kein Architektur-Umbau. Ein Unit-Test verifiziert dass der Prompt die neuen Schlüsselphrasen enthält (via Anthropic-Mock der bereits im Projekt existiert).

**Tech Stack:** TypeScript, Anthropic Claude Sonnet 4.6, Vitest

---

## File Map

| File | Action |
|------|--------|
| `src/lib/ai.ts` | Prompt-Text + max_tokens in `scanRecipeFromImage` anpassen |
| `__tests__/lib/ai.test.ts` | Test: Prompt enthält Schlüsselphrasen für Schrittfolge |

---

### Task 1: Prompt verbessern + testen

**Files:**
- Modify: `src/lib/ai.ts` (Zeilen 144–169)
- Modify: `__tests__/lib/ai.test.ts`

- [ ] **Step 1: Failing Test schreiben**

In `__tests__/lib/ai.test.ts` importiere `scanRecipeFromImage` und füge am Ende der Datei einen neuen describe-Block hinzu:

```typescript
import { validateGeneratedRecipe, stripMarkdownCodeBlock, extractShoppingItemsWithAI, scanRecipeFromImage } from "@/lib/ai";
```

(Den bestehenden Import auf Zeile 14 um `scanRecipeFromImage` erweitern.)

Dann am Ende der Datei:

```typescript
describe("scanRecipeFromImage prompt", () => {
  beforeEach(() => {
    mockCreate.mockResolvedValue({
      content: [{ type: "text", text: JSON.stringify({
        title: "Test",
        description: "",
        servings: 2,
        prepTime: 10,
        cookTime: 20,
        instructions: ["Schritt 1"],
        ingredients: [{ name: "Salz", amount: 1, unit: "prise", category: "Sonstiges" }],
        tags: [],
        hasPhoto: false,
      })}],
    });
  });

  it("sends prompt that instructs nachkochbar step order", async () => {
    await scanRecipeFromImage("base64data", "image/jpeg", "de");
    const call = mockCreate.mock.calls[0][0];
    const promptText = call.messages[0].content[1].text as string;
    expect(promptText).toMatch(/nachkochen/i);
    expect(promptText).toMatch(/oben nach unten/i);
    expect(promptText).toMatch(/Lesefehler/i);
  });

  it("uses max_tokens of at least 3000", async () => {
    await scanRecipeFromImage("base64data", "image/jpeg", "de");
    const call = mockCreate.mock.calls[0][0];
    expect(call.max_tokens).toBeGreaterThanOrEqual(3000);
  });
});
```

- [ ] **Step 2: Test laufen lassen — müssen FAIL**

```bash
cd /Users/florian/Development/railway
npm test -- __tests__/lib/ai.test.ts 2>&1 | tail -20
```

Expected: FAIL — `expect(promptText).toMatch(/nachkochen/i)` schlägt fehl (alter Prompt hat das Wort nicht).

- [ ] **Step 3: Prompt + max_tokens in `src/lib/ai.ts` anpassen**

In `src/lib/ai.ts`, Funktion `scanRecipeFromImage` (ab Zeile 142), ersetze:

```typescript
  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 2000,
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
            text: `Extract the recipe from this image. Translate to ${language === "de" ? "German" : "English"} if needed.

Respond ONLY with a JSON object matching this exact schema (no markdown, no explanation):
{
  "title": "string",
  "description": "string",
  "servings": number,
  "prepTime": number (minutes, estimate if not shown),
  "cookTime": number (minutes, estimate if not shown),
  "instructions": ["step 1", "step 2", ...],
  "ingredients": [{"name": "string", "amount": number, "unit": "g|kg|ml|l|stueck|el|tl|prise|bund|dose|packung", "category": "${CATEGORY_LIST}"}],
  "tags": ["tag1", "tag2"],
  "hasPhoto": boolean (true if a photo of the prepared dish is visible in this image, not just text or blank paper),
  "photoRegion": { "x": number, "y": number, "w": number, "h": number } (nur wenn hasPhoto true — Koordinaten des Gericht-Fotos in Prozent 0-100 des Originalbilds, x/y = linke obere Ecke, w/h = Breite/Höhe)
}`,
          },
        ],
      },
    ],
  });
```

mit:

```typescript
  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 3000,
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
            text: `Du siehst ein Foto einer Rezeptseite aus einem Kochbuch oder einer Zeitschrift.
Extrahiere das Rezept so vollständig und exakt, dass jemand es anhand deiner Ausgabe nachkochen kann.
Übersetze ins ${language === "de" ? "Deutsche" : "Englische"} falls nötig.

Für das Feld "instructions" gilt:
- Lies die Schritte in der Reihenfolge wie sie auf der Seite stehen (von oben nach unten; bei Spalten-Layout erst linke Spalte, dann rechte).
- Die Reihenfolge muss logisch nachkochbar sein.
- Jeder Schritt ist eine vollständige, eigenständige Aktion.
- Füge keinen Schritt ein der nur durch einen Lesefehler doppelt erscheint — echte Wiederholungen die das Rezept vorsieht sind korrekt.
- Erfinde keine Schritte die im Bild nicht sichtbar sind. Ist ein Schritt abgeschnitten, übernimm was lesbar ist.

Antworte NUR mit einem JSON-Objekt exakt nach diesem Schema (kein Markdown, keine Erklärung):
{
  "title": "string",
  "description": "string",
  "servings": number,
  "prepTime": number (Minuten, schätzen wenn nicht angegeben),
  "cookTime": number (Minuten, schätzen wenn nicht angegeben),
  "instructions": ["schritt 1", "schritt 2", ...],
  "ingredients": [{"name": "string", "amount": number, "unit": "g|kg|ml|l|stueck|el|tl|prise|bund|dose|packung", "category": "${CATEGORY_LIST}"}],
  "tags": ["tag1", "tag2"],
  "hasPhoto": boolean (true wenn ein Foto des fertigen Gerichts sichtbar ist, nicht nur Text oder leeres Papier),
  "photoRegion": { "x": number, "y": number, "w": number, "h": number } (nur wenn hasPhoto true — Koordinaten des Gericht-Fotos in Prozent 0-100 des Originalbilds, x/y = linke obere Ecke, w/h = Breite/Höhe)
}`,
          },
        ],
      },
    ],
  });
```

**Hinweis:** `CATEGORY_LIST` ist eine Konstante die weiter oben in `ai.ts` definiert ist — sie bleibt unverändert im Template-String.

- [ ] **Step 4: Tests laufen lassen — müssen PASS**

```bash
cd /Users/florian/Development/railway
npm test -- __tests__/lib/ai.test.ts 2>&1 | tail -20
```

Expected: alle Tests grün, inkl. der zwei neuen.

- [ ] **Step 5: TypeScript check**

```bash
cd /Users/florian/Development/railway
npx tsc --noEmit 2>&1 | head -20
```

Expected: keine Fehler.

- [ ] **Step 6: Commit**

```bash
cd /Users/florian/Development/railway
git add src/lib/ai.ts __tests__/lib/ai.test.ts
git commit -m "feat: improve scan prompt for step order and completeness"
```

---

### Task 2: Regression + Push

- [ ] **Step 1: Vollständige Regression**

```bash
cd /Users/florian/Development/railway
npm run test:regression 2>&1 | tail -20
```

Expected: alle Tests grün.

- [ ] **Step 2: Push**

```bash
git push
```

---

## Verification

1. `npm run test:regression` — alle Suites grün
2. Manueller Smoke Test: Foto einer Rezeptseite mit mehreren Schritten scannen → Schritte erscheinen in der richtigen Koch-Reihenfolge, keine Duplikate durch Extraktionsfehler
