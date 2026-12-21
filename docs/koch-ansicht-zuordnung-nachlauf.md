# Koch-Ansicht: Zuordnung Schritt → Zutaten

Die Koch-Ansicht (`/kd/recipes/[id]`) hebt links die Zutaten hervor, die der
aktuelle Schritt braucht. Seit #221 liegt dafür eine Zuordnung am Rezept
(`Recipe.stepIngredients`, Json), die ein Haiku-Aufruf beim Speichern berechnet
(`assignStepIngredients` in `src/lib/ai.ts`). Der Code prüft die Antwort gegen
die Schritte und Zutaten des Rezepts (`src/lib/step-ingredients.ts`).

Gespeichert wird je Reiter der Ansicht, mit einem Fingerabdruck über Schritte und
Zutatennamen des Reiters. Ändert sich eines davon, passt der Fingerabdruck nicht
mehr, die Ansicht ignoriert die Zuordnung und nimmt den Namensvergleich. Dasselbe
gilt, wenn das Feld leer ist oder das Modell beim Speichern ausgefallen ist.

Neu berechnet wird beim Anlegen und beim Ändern von Schritten, Zutaten oder
Komponenten, über `src/lib/recipes.ts` (Browser, Agent-Pfad, MCP). Es zählt gegen
das KI-Budget der Familie wie Nährwerte und Hauptzutaten.

## Nachlauf für bestehende Rezepte

Kosten: ein Haiku-Aufruf je Rezept. Das Skript prüft kein Familien-Budget und
schreibt, wenn man `--apply` angibt, in die Datenbank, auf die `DATABASE_URL`
zeigt. Ohne `--apply` ist es ein Probelauf: Er ruft das Modell auch auf, schreibt
aber nichts und zeigt je Schritt die zugeordneten Zutaten. Das Skript nennt als
Erstes Host und Datenbankname (ohne Zugangsdaten); prüfe sie, bevor du `--apply` setzt.

Gib die Werte nicht auf der Kommandozeile ein, sonst landen sie im Shell-Verlauf (#339). `--env-file`
liest `ANTHROPIC_API_KEY` und `DATABASE_URL` aus der von 1Password eingehängten
`.env`; steht eine der beiden Variablen schon in deiner Shell-Umgebung, gilt dieser Wert und nicht der aus der Datei.

```bash
npx tsx --env-file=.env scripts/backfill-step-ingredients.ts
```

Zeigt `DATABASE_URL` in der `.env` nicht auf die Produktion, kommt die
Datenbank-URL von Railway (der Schlüssel bleibt in der `.env`):

```bash
railway run --service Postgres sh -c \
  'DATABASE_URL="$DATABASE_PUBLIC_URL" npx tsx --env-file=.env scripts/backfill-step-ingredients.ts'
```

Danach derselbe Befehl mit `--apply`. Ein erneuter Lauf fasst nur Rezepte ohne
gültige Zuordnung an, `--apply --all` berechnet alle neu (etwa nach einer Änderung am
Prompt).

## Danach prüfen

```sql
SELECT count(*) FROM "Recipe" WHERE "stepIngredients" IS NULL;
```

Rezepte ohne Schritte oder ohne Zutaten haben nichts zuzuordnen: das Skript
zählt sie als „nichts zuzuordnen“, rechnet sie nicht und lässt das Feld leer.
Die Abfrage oben zählt sie deshalb mit; ein zweiter Lauf meldet trotzdem
„0 von … zu berechnen“. „Vom Modell ohne brauchbare Zuordnung“ sind dagegen
Rezepte, bei denen der Aufruf fehlschlug oder nichts Brauchbares kam; sie kommen
beim nächsten Lauf wieder dran.
