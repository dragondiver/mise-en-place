# Kochbuch: Hauptzutaten-Nachlauf

Der Zutaten-Index im Kochbuch zeigt seit #169 nur die Hauptzutaten eines Rezepts
unter ihrem Kernnamen (`Recipe.mainIngredients`). Neue und in den Zutaten
geänderte Rezepte beurteilt die KI beim Speichern. Bestehende Rezepte füllt
einmalig `scripts/backfill-main-ingredients.ts`. Rezepte ohne Urteil stehen im
Kochbuch unter „Noch nicht eingeordnet“.

Kosten: ein Haiku-Aufruf je Rezept. Das Skript prüft kein Familien-Budget und
schreibt in die Datenbank, auf die `DATABASE_URL` zeigt.

## Lauf

Erst der Probelauf, er schreibt nichts und zeigt am Ende die Liste aller
Index-Einträge. Dort sieht man, ob dieselbe Zutat unter zwei Namen steht.

Gib die Werte nicht auf der Kommandozeile ein, sonst landen sie im Shell-Verlauf (#339). `--env-file`
liest `ANTHROPIC_API_KEY` und `DATABASE_URL` aus der von 1Password eingehängten
`.env`; steht eine der beiden Variablen schon in deiner Shell-Umgebung, gilt dieser Wert und nicht der aus der Datei.

```bash
npx tsx --env-file=.env scripts/backfill-main-ingredients.ts --dry-run
```

Zeigt `DATABASE_URL` in der `.env` nicht auf die Produktion, kommt die
Datenbank-URL von Railway (der Schlüssel bleibt in der `.env`):

```bash
railway run --service Postgres sh -c \
  'DATABASE_URL="$DATABASE_PUBLIC_URL" npx tsx --env-file=.env scripts/backfill-main-ingredients.ts --dry-run'
```

Dann derselbe Befehl ohne `--dry-run`. Ein erneuter Lauf fasst nur Rezepte ohne
Urteil an. `--all` beurteilt alle Rezepte neu, etwa nach einer Änderung am Prompt
in `identifyMainIngredients` (`src/lib/ai.ts`). Die erste Hauptzutat einer Liste
gilt als die wichtigste, „Ähnliche Rezepte“ baut darauf auf
(`rankSimilarRecipes` in `src/lib/kochbuch.ts`). Von Hand korrigierte Einträge
überschreibt `--all`.

## Danach prüfen

```sql
SELECT count(*) FROM "Recipe" WHERE cardinality("mainIngredients") = 0;
```

Die Zahl sollte 0 sein, sonst stehen die Rezepte unter „Noch nicht eingeordnet“.
