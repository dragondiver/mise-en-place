# Kochbuch: Nährwert-Nachlauf für Rezepte ohne Werte

Die Kochbuch-Filter „proteinreich“ und „ballaststoffreich“ (#156) brauchen
`caloriesPerServing`, `proteinPerServing` und `fiberPerServing`. Rezepte ohne
diese Werte gelten im Kochbuch als **unbekannt**, nicht als „nein“. Der
Nachlauf füllt sie einmalig mit `estimateNutrition` (`src/lib/ai.ts`).

Das Skript ist `scripts/backfill-nutrition.ts` (bereits im Repo, hier nur
dokumentiert). Es

- nimmt alle Rezepte mit `caloriesPerServing = null`, älteste zuerst,
- schätzt Nährwerte pro Portion aus den Zutaten (ein KI-Aufruf je Rezept),
- schreibt die sieben `*PerServing`-Felder und gleicht das Tag `proteinreich`
  ab (`syncProteinreichTag`),
- wartet 200 ms zwischen den Rezepten und überspringt Rezepte, bei denen die
  Schätzung fehlschlägt (sie bleiben „unbekannt“ und beim nächsten Lauf dran).

## Vorbereitung

Kosten: ein Anthropic-Aufruf je Rezept ohne Werte. Vorher zählen:

```sql
SELECT count(*) FROM "Recipe" WHERE "caloriesPerServing" IS NULL;
```

Das Skript prüft kein Familien-Budget (`ai-budget`) und schreibt in die
Datenbank, auf die `DATABASE_URL` zeigt. **Zuerst gegen eine lokale oder Test-
Datenbank laufen lassen und das Ergebnis ansehen.** Gegen Produktion nur
bewusst und nach Rückfrage.

## Lauf

Gib die Werte nicht auf der Kommandozeile ein, sonst landen sie im Shell-Verlauf (#339). `--env-file`
liest `ANTHROPIC_API_KEY` und `DATABASE_URL` aus der von 1Password eingehängten
`.env` (Environment des Repos, nicht im Git). Steht eine der beiden Variablen
schon in deiner Shell-Umgebung, gilt dieser Wert und nicht der aus der Datei.

```bash
npx tsx --env-file=.env scripts/backfill-nutrition.ts
```

Zeigt `DATABASE_URL` in der `.env` nicht auf die Produktion, kommt die
Datenbank-URL von Railway (der Schlüssel bleibt in der `.env`):

```bash
railway run --service Postgres sh -c \
  'DATABASE_URL="$DATABASE_PUBLIC_URL" npx tsx --env-file=.env scripts/backfill-nutrition.ts'
```

Die Ausgabe zeigt je Rezept `✓` (mit kcal und Eiweiß), `⚠`
(Schätzung fehlgeschlagen) oder `✗` (Fehler), am Ende die Summe.

## Danach prüfen

- Dieselbe `SELECT count(*)`-Abfrage: sie sollte nur noch die `⚠`/`✗`-Rezepte
  zählen.
- Im Kochbuch (`/kochbuch`) zeigt der Filter hinter „Proteinreich“ und
  „Ballaststoffreich“ die Zahl der verbleibenden unbekannten Rezepte.
- Erneuter Lauf ist ungefährlich: er fasst nur Rezepte ohne Kalorien an.

## Tag `proteinreich` neu setzen (#208)

Der Tag folgt seit #208 derselben Regel wie der Kochbuch-Filter (`isProteinRich`,
mind. 20 % der Energie aus Eiweiß); die frühere 25-g-Schwelle entfällt. Bestehende
Tags stammen noch aus der alten Regel und werden einmalig abgeglichen:

```bash
npx tsx --env-file=.env scripts/backfill-proteinreich.ts --dry-run   # nur anzeigen
npx tsx --env-file=.env scripts/backfill-proteinreich.ts             # schreiben
```

Auch hier gilt: Soll es in die Produktion schreiben und zeigt die `.env` woandershin,
die Railway-Variante von oben nehmen.

Kein KI-Aufruf. Ausgabe: eine Zeile je geändertem Rezept (`+` gesetzt, `-` entfernt).
