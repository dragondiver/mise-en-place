# Kochbuch: Profil-Nachlauf (Küche, Diät, Saison)

Seit #157 hat jedes Rezept drei Urteile: `Recipe.cuisine` (eine von elf Küchen aus
`src/lib/cuisines.ts`), `Recipe.diet` (`vegan`, `vegetarisch`, `fleisch`; `fleisch`
heißt: enthält Fleisch oder Fisch) und `Recipe.seasonMonths` (Monate 1 bis 12,
zwölf Monate sind ganzjährig). Ein Modellaufruf je Rezept (`profileRecipe` in
`src/lib/ai.ts`, Haiku 5.5) liefert alle drei. Neue Rezepte und Rezepte, bei denen
sich Zutaten oder Titel ändern, beurteilt die KI beim Speichern im Hintergrund,
zusammen mit den Hauptzutaten. Bestehende Rezepte füllt einmalig
`scripts/backfill-recipe-profile.ts`.

Bis zum Nachlauf sind die Urteile leer. Das ist „unbekannt“, nicht „nein“: Die
Filter „Vegetarisch“, „Vegan“ und „Gerade Saison“ und die Küchenauswahl im Kochbuch
zeigen ein Rezept ohne Urteil nicht, und die Küchenauswahl nennt, wie viele
unbekannt sind.

Kosten: ein Haiku-Aufruf je Rezept (etwa 55 Rezepte), im Probelauf noch einmal so
viele. Titel und Zutatennamen gehen dabei an Anthropic, wie bei den Hauptzutaten.
Das Skript prüft kein Familien-Budget.

## Lauf

Das Skript ist ohne Flag ein Probelauf: Es ruft das Modell auf und schreibt
nichts. Geschrieben wird nur mit `--apply`. Es druckt zuerst Host und Datenbankname
(ohne Zugangsdaten), damit man sieht, wohin es schreiben würde.

Die Werte stehen nicht auf der Kommandozeile (Shell-Verlauf, #339). `--env-file`
liest sie aus einer Datei, hier die von 1Password eingehängte `.env`; sie braucht
`ANTHROPIC_API_KEY` und `DATABASE_URL`. Ein Wert, der schon in der Umgebung steht,
gewinnt gegen die Datei.

```bash
# 1. Probelauf, schreibt nichts
npx tsx --env-file=.env scripts/backfill-recipe-profile.ts

# 2. Ausgabe lesen, dann schreiben
npx tsx --env-file=.env scripts/backfill-recipe-profile.ts --apply
```

Zeigt `DATABASE_URL` in der `.env` nicht auf die Produktion, kommt die
Datenbank-URL von Railway statt aus der Datei (der Schlüssel bleibt in der `.env`):

```bash
railway run --service Postgres sh -c \
  'DATABASE_URL="$DATABASE_PUBLIC_URL" npx tsx --env-file=.env scripts/backfill-recipe-profile.ts'
```

Die Zeile `Ziel:` am Anfang der Ausgabe zeigt, ob es die Produktion ist.

Ohne `--all` fasst das Skript nur Rezepte ohne Diät-Urteil an, ein zweiter Lauf
beurteilt also nur, was beim ersten kein Urteil bekam. `--all` beurteilt alle neu,
etwa nach einer Änderung am Prompt in `profileRecipe`. Solange der Nachlauf noch
nie mit `--apply` lief (Stand 16.12.2026), reicht nach Änderungen am Prompt ein
einfaches `--apply`: Es ist noch kein Urteil geschrieben, das ersetzt werden müsste. Ein Feld, das das Modell
nicht brauchbar beantwortet (Küche außerhalb der Liste, Monate außerhalb 1 bis 12),
bleibt leer und überschreibt kein altes Urteil.

## Was der Probelauf zeigt

- Je Rezept eine Zeile: Küche, Diät, Saison.
- Am Ende die Zählung je Küche und je Diät, dazu die Zahl der Rezepte je Monat.
  `(offen)` heißt: kein brauchbares Urteil für dieses Feld.
- Die Hinweise der Diät-Prüfung: Rezepte, bei denen das Modell „vegetarisch“ oder
  „vegan“ sagt und ein Zutatenname ein Tierwort trägt (Fleisch, Speck, Fisch …, bei
  vegan auch Milch, Sahne, Butter, Käse, Ei, Honig). Das sind Anregungen zum
  Nachsehen. Der Code ändert das Urteil nie; bei „Kokosmilch“ oder „Hafermilch“
  schlägt die Prüfung gar nicht erst an.

Die Diät-Regeln im Prompt (`buildProfilePrompt` in `src/lib/cuisines.ts`): Nennt
eine Zutat eine pflanzliche Alternative („Hühnerbrühe oder Gemüsebrühe“, „Ghee
(oder Olivenöl)“), zählt die Alternative. Butter, Ghee, Käse, Ei und Honig sind
vegetarisch. Fisch und Meeresfrüchte bleiben `fleisch`, weil es keinen Wert für
Fisch gibt. Die Tags des Rezepts gehen als Hinweis mit; bei einem Widerspruch
gelten die Zutaten. „gehackt“ löst keinen Hinweis aus, „Hackfleisch“ und
„Rinderhack“ schon.

Kann das Modell ein Rezept nicht beurteilen (Antwort ohne lesbares JSON), fragt
`profileRecipe` einmal neu. Bleibt es dabei, steht in der Warnung davor der Titel,
der Stop-Grund und die Länge der Antwort, nichts vom Rezepttext.

Die Küche „deutsch“ heißt in der Oberfläche „deutsch/österreichisch“; österreichische
Gerichte zählen im Prompt als deutsch. Der gespeicherte Schlüssel bleibt `deutsch`.

Die Küche lässt sich im Bearbeiten-Formular des Rezepts von Hand ändern (auch auf
„keine“). Dann steht `Recipe.cuisineManual = true`, und weder das Beurteilen beim
Speichern noch dieses Skript, auch mit `--all`, überschreibt sie. Diät und Saison
bleiben Urteil der KI. Im Probelauf steht bei so einem Rezept „(von Hand, bleibt)“,
in der Küchenzählung die von Hand gesetzte Küche. Ein Rezept, dessen Küche man
wieder der KI überlassen will, setzt man in der Datenbank zurück:
`UPDATE "Recipe" SET "cuisineManual" = false WHERE id = '…';`, danach `--all`.

Zur Stichprobe: Liegt mehr als etwa eines von zehn Rezepten daneben, den Prompt in
`profileRecipe` nachziehen und mit `--all` wiederholen.

## Danach prüfen

```sql
SELECT count(*) FROM "Recipe" WHERE diet IS NULL OR (cuisine IS NULL AND NOT "cuisineManual") OR cardinality("seasonMonths") = 0;
SELECT cuisine, count(*) FROM "Recipe" GROUP BY 1 ORDER BY 2 DESC;
```

Die erste Zahl sollte 0 sein. Im Kochbuch (`/kochbuch`) zeigen „Vegetarisch“, „Vegan“,
„Gerade Saison“ (aktueller Monat nach Berliner Zeit) und die Küchenauswahl dann
alle beurteilten Rezepte.

Die vorhandenen Tags („vegetarisch“, „italienisch“ …) bleiben unangetastet. Die
Filter lesen die neuen Felder, nicht die Tags.
