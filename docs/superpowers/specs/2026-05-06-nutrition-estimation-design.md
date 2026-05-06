# Nährwert-Schätzung Design

## Ziel

AI-geschätzte Nährwerte pro Portion für jedes Rezept — berechnet beim Erstellen/Bearbeiten, einmalig für Bestandsrezepte per Backfill. Automatisches Setzen/Entfernen des Tags `proteinreich` wenn Protein > 25 g.

## Datenschicht

Sieben nullable `Decimal?`-Spalten direkt auf dem `Recipe`-Modell (keine neue Tabelle):

```prisma
caloriesPerServing     Decimal?
proteinPerServing      Decimal?
fatPerServing          Decimal?
saturatedFatPerServing Decimal?
carbsPerServing        Decimal?
sugarPerServing        Decimal?
fiberPerServing        Decimal?
```

Alle Werte **pro Portion**, in kcal bzw. Gramm, gerundet auf eine Dezimalstelle. `null` bedeutet: noch nicht berechnet (z.B. manuell angelegte Rezepte ohne AI-Call).

Migration: `npx prisma migrate dev --name add_nutrition_fields`

## AI-Schätzung

Neue Funktion `estimateNutrition()` in `src/lib/ai.ts`:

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

export async function estimateNutrition(
  ingredients: { name: string; amount: number; unit: string }[],
  servings: number
): Promise<NutritionEstimate>
```

- Modell: `claude-sonnet-4-6` (konsistent mit allen anderen AI-Funktionen)
- Prompt: Zutaten + Mengen + Portionsgröße → JSON mit 7 Werten pro Portion
- Fehler → silent fail (wirft nicht, gibt `null` zurück oder Aufrufer behandelt den Fehler); Felder bleiben `null` im DB, kein Hard-Fail beim Speichern
- Werte sind Schätzungen — im UI durch `~` vor den Kalorien kenntlich gemacht

### Wann wird gerechnet

| Auslöser | Bedingung |
|---|---|
| `POST /api/recipes` | Immer, nach dem Insert |
| `PUT /api/recipes/[id]` | Nur wenn `ingredients` oder `servings` im Body enthalten sind |
| `scripts/backfill-nutrition.ts` | Einmalig für alle Rezepte mit `caloriesPerServing IS NULL` |

Alle Berechnungen sind **synchron** — kein Background-Job. Die Extra-Sekunde beim Speichern ist akzeptabel.

## Auto-Tagging „proteinreich"

Helper `syncProteinreichTag(recipeId, proteinPerServing, tx)`:

- Wird nach jedem Nutrition-Update aufgerufen (innerhalb derselben Transaktion)
- **Protein > 25 g**: Tag `proteinreich` per Upsert anlegen + `RecipeTag` verknüpfen (falls noch nicht vorhanden)
- **Protein ≤ 25 g oder null**: `RecipeTag` für `proteinreich` löschen (falls vorhanden)
- Idempotent — mehrfach aufrufbar, Backfill-sicher
- Tag-Name: `proteinreich` (lowercase, konsistent mit bestehenden Tags)

Der Tag ist für den User sichtbar. Wird er manuell entfernt, setzt das nächste Neuberechnen ihn wieder (wenn Protein > 25 g) — das ist das erwartete Verhalten.

## Backfill-Script

`scripts/backfill-nutrition.ts` — ausführbar mit `npx tsx scripts/backfill-nutrition.ts`:

- Lädt alle Rezepte mit `caloriesPerServing IS NULL` aus der DB (inklusive Zutaten)
- Verarbeitet sequenziell mit 200 ms Pause zwischen Calls (Rate-Limit-Schutz)
- Pro Rezept: `estimateNutrition()` → DB-Update → `syncProteinreichTag()`
- Fortschrittsausgabe: `[3/12] Apfelkuchen ✓`
- Einzelne Fehler werden geloggt und übersprungen — Script läuft durch
- Kann mehrfach ausgeführt werden (überspringt Rezepte mit vorhandenen Werten)

## UI

### Rezept-Detailseite

Position: nach Beschreibung und Tags, **vor den Zutaten** (Metadaten-Block).

Zwei dezente Textzeilen (stone-400 Labels, stone-600 Werte):

```
~432 kcal · 31 g Eiweiß · 18 g Fett · 38 g KH
davon: 6 g ges. Fettsäuren · 12 g Zucker · 4 g Ballaststoffe
```

- Nur angezeigt wenn `caloriesPerServing` nicht null
- Kein Label „Nährwerte", kein Tabellen-Layout — inline, dezent
- `~` vor kcal signalisiert Schätzung

### Rezeptkarten (Listenansicht)

Kleine Pill unten rechts, nur wenn `caloriesPerServing` vorhanden:

```
432 kcal · 31 g Protein
```

Styling: stone-100 Hintergrund, stone-500 Text — leichter als die amber Tags.

Wenn Nährwerte `null`: weder Pill noch Platzhalter angezeigt.

## Betroffene Dateien

| Datei | Änderung |
|---|---|
| `prisma/schema.prisma` | 7 Decimal?-Spalten auf Recipe |
| `src/lib/ai.ts` | `estimateNutrition()` + `NutritionEstimate` type |
| `src/app/api/recipes/route.ts` | POST: nutrition nach Insert berechnen |
| `src/app/api/recipes/[id]/route.ts` | PUT: nutrition bei Zutaten-/Servings-Änderung neu berechnen |
| `src/lib/nutrition-helpers.ts` | `syncProteinreichTag()` helper (neu) |
| `scripts/backfill-nutrition.ts` | Backfill-Script (neu) |
| `src/app/[locale]/recipes/page.tsx` | Rezeptkarte: kcal+Protein Pill |
| `src/app/[locale]/recipes/[id]/page.tsx` | Detailseite: Nährwert-Zeilen vor Zutaten |
| `messages/de.json` + `messages/en.json` | Übersetzungskeys für Nährwerte |

## Nicht im Scope

- Manuelle Eingabe von Nährwerten durch den User
- Nährwerte in der Mahlzeitenplanung/Kalender
- Filterung nach Kalorien in der Rezeptliste
- Automatisches Neuberechnen wenn der User eine Zutat umbenennt (nur explizite Recipe-Edits)
