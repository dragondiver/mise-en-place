# Foto-Scan Qualität verbessern

## Ziel

Der `scanRecipeFromImage`-Prompt wird verbessert, sodass extrahierte Rezepte vollständig und in der richtigen Koch-Reihenfolge ausgegeben werden — nachkochbar ohne Nacharbeit.

---

## Problem

Der aktuelle Prompt (`src/lib/ai.ts`, Funktion `scanRecipeFromImage`) gibt zu wenig Kontext:

- Kein Hinweis, dass es sich um ein Foto einer Rezeptseite handelt
- Keine Anweisung zur Leserichtung (Spalten, Fließtext, gemischte Layouts)
- Keine Anforderung an die Koch-Logik der Schrittfolge
- Wiederholungen und fehlende Schritte werden nicht verhindert
- `max_tokens: 2000` kann bei langen Rezepten zu Abschneidungen führen

---

## Änderungen

### `src/lib/ai.ts` — `scanRecipeFromImage`

**Prompt-Einstieg** (ersetzt `"Extract the recipe from this image. Translate to ... if needed."`):

```
Du siehst ein Foto einer Rezeptseite aus einem Kochbuch oder einer Zeitschrift.
Extrahiere das Rezept so vollständig und exakt, dass jemand es anhand deiner Ausgabe nachkochen kann.
Übersetze ins ${language === "de" ? "Deutsche" : "Englische"} falls nötig.
```

**Neue Anweisungen für `instructions`** (als Kommentar im Schema-Abschnitt):

```
"instructions": [
  // Lies die Schritte in der Reihenfolge wie sie auf der Seite stehen
  // (von oben nach unten; bei Spalten-Layout erst linke Spalte, dann rechte).
  // Die Reihenfolge muss logisch nachkochbar sein.
  // Jeder Schritt ist eine vollständige, eigenständige Aktion.
  // Füge keinen Schritt ein der nur durch einen Lesefehler doppelt erscheint —
  // echte Wiederholungen die das Rezept explizit vorsieht sind korrekt und bleiben.
  // Erfinde keine Schritte die im Bild nicht sichtbar sind —
  // ist ein Schritt abgeschnitten, übernimm was lesbar ist.
  "schritt 1", "schritt 2", ...
]
```

**`max_tokens`**: 2000 → 3000

---

## Nicht in Scope

- Zweistufige Extraktion (OCR + Strukturierung)
- Chain-of-Thought
- PDF-Import-Prompt (separates Feature)
- UI-Änderungen
