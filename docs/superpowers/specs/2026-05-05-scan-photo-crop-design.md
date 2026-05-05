# Scan Photo Crop Design

**Goal:** Beim Rezept-Scan liefert Claude Koordinaten des sichtbaren Gericht-Fotos. Der Client schneidet diesen Bereich aus dem Originalbild aus (Canvas API) und lädt nur den Crop hoch. Ist der Crop zu klein oder liefert Claude keine Koordinaten, wird kein Bild gesetzt.

**Architecture:** Einzige Änderung an zwei Stellen: `ai.ts` (Prompt-Schema + Typ) und `scan/page.tsx` (Canvas-Crop-Logik vor R2-Upload). Kein neuer Endpunkt, keine Schemaänderung.

**Tech Stack:** Next.js App Router, TypeScript, Canvas API (Browser), Cloudflare R2

---

## Datenmodell

Keine Schemaänderung. `Recipe.imageUrl String?` bleibt unverändert.

`GeneratedRecipe` bekommt ein neues optionales Feld:
```ts
photoRegion?: { x: number; y: number; w: number; h: number };
```
Koordinaten in Prozent (0–100) relativ zur Bildgröße.

---

## Claude-Prompt-Änderung

In `scanRecipeFromImage` wird das JSON-Schema um `photoRegion` erweitert:

```json
"photoRegion": { "x": number, "y": number, "w": number, "h": number }
```

*Nur gesetzt wenn `hasPhoto: true`. Koordinaten in Prozent (0–100) des Originalbilds. x/y = linke obere Ecke, w/h = Breite/Höhe des Gericht-Fotos.*

---

## Client-Logik in `scan/page.tsx`

Neue Funktion `cropImageToRegion(file, region)`:
1. `createImageBitmap(file)` → lädt Bild in Browser-Speicher
2. Canvas auf Crop-Größe setzen
3. `ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH)`
4. `canvas.toBlob(...)` → `image/jpeg`, Qualität 0.85
5. Gibt `File | null` zurück

**Fallback-Regeln (Option B):**
- Crop kleiner als 100×100 px → `null`
- `photoRegion` fehlt oder ungültig → `null`
- Canvas/Blob-Fehler → `null`

In `handleFileSelect` nach dem Scan:
```
if hasPhoto && photoRegion → cropImageToRegion → upload crop oder kein Bild
else → kein Bild
```

---

## Tests

**Unit-Tests** (`__tests__/lib/ai.test.ts`):
- `validateGeneratedRecipe` gibt `photoRegion` korrekt durch wenn vorhanden
- `validateGeneratedRecipe` gibt `undefined` wenn `photoRegion` fehlt

**E2E-Tests** (`e2e/recipe-scan.spec.ts`):
- Scan-Seite lädt korrekt (bereits vorhanden)

Canvas-Crop-Logik ist Browser-only und wird nicht unit-getestet (kein JSDOM-Canvas-Support).

---

## File Map

| Datei | Aktion | Zweck |
|-------|--------|-------|
| `src/lib/ai.ts` | Ändern | `photoRegion` in `GeneratedRecipe`, `validateGeneratedRecipe`, `scanRecipeFromImage`-Prompt |
| `src/app/[locale]/recipes/scan/page.tsx` | Ändern | `cropImageToRegion`-Funktion, Crop-Upload-Logik |
| `__tests__/lib/ai.test.ts` | Ändern | Unit-Tests für `photoRegion`-Durchleitung |
