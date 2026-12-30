# Agenten-API (`/api/agent/*`)

Über diese Endpunkte reden Geräte ohne Browser mit mise-en-place. Heute ruft
nur das KI-Telefon (ki-telefon) sie direkt auf. Elektra (rundfunk) ruft nicht
selbst auf, sondern über den Werkzeugdienst von ki-telefon auf telefon-ki; die
Schlüssel für mise-en-place bleiben dort. Das Küchen-Display (kuechen-display)
ruft sie nicht auf. Es zeigt die Koch-Ansicht im Browser (`/<locale>/kd/recipes`);
deren Seiten holen ihre Daten über `/api/kd/today` und `/api/kd/recipes` mit
der Anmeldung der Familie, nicht mit dem `AGENT_SECRET`. Diese Datei ist der Vertrag. Wer eine Route hier ändert, prüft
ki-telefon einschließlich des Werkzeugdienstes mit.

Der Claude-Connector (`/api/mcp`) ist ein eigener Weg mit OAuth und steht in
`README.de.md` (Abschnitt „MCP“, englisch: `README.md`).

## Anmeldung

Jede Anfrage braucht den Header

```
Authorization: Bearer <AGENT_SECRET>
```

Das Secret steht in der Umgebungsvariable `AGENT_SECRET`. Die Familie ergibt
sich aus `AGENT_FAMILY_EMAIL`: Der Agent sieht und schreibt nur die Rezepte und
die Einkaufsliste der Familie dieses Nutzers. Fehlt eins davon oder stimmt das
Secret nicht, antwortet jede Route mit `401 {"error": "Unauthorized"}`.
Code: `src/lib/agent-auth.ts`.

Fehler kommen immer als `{"error": …}`. Bei den lesenden Suchrouten ist
`error` ein Satz, bei POST und PUT die Feldfehler von zod
(`{"error": {"title": ["…"]}}`). Ist der Body einer POST- oder PUT-Route
gar kein JSON, kommt `400 {"error": "body must be valid JSON"}`.

## Übersicht

| Methode und Pfad | Zweck |
|---|---|
| `GET /api/agent/recipes` | Rezepte suchen, Kurzform zum Vorlesen |
| `GET /api/agent/recipes/{id}/similar` | Ähnliche Rezepte, Kurzform |
| `GET /api/agent/recipes/{id}` | Ein Rezept vollständig lesen |
| `POST /api/agent/recipes` | Rezept anlegen |
| `PUT /api/agent/recipes/{id}` | Rezept ändern (Teil-Update) |
| `GET /api/agent/shopping` | Aktuelle Einkaufsliste lesen |
| `POST /api/agent/shopping/items` | Artikel auf die Einkaufsliste setzen |

## Rezepte suchen

`GET /api/agent/recipes?q=…&filter=…&limit=…`

Findet dieselben Rezepte wie das Suchfeld und die Filter auf der
Kochbuch-Seite. Beide rufen `searchKochbuch` in `src/lib/kochbuch-gruppen.ts`
auf. Das heißt:

- Die Suche läuft mit MiniSearch im Speicher. Suche zuerst über die
  Hauptzutaten, ohne Rücksicht auf Groß- und Kleinschreibung, Umlaute und ein
  Plural-n ("hahnchen" findet "Hähnchen"). Wortanfänge und Wortenden treffen
  ("auberg", "suppe" in "Hühnersuppe").
- Mehrere Wörter: Alle müssen passen. Füllwörter ("mit", "und", "auf" und
  ein paar mehr, Liste `FILLER_WORDS`) und Wörter unter 3 Buchstaben fallen
  weg ("Lachs mit Reis" findet "Lachs auf Reis"). Besteht der Suchtext nur aus
  solchen Wörtern ("ei"), trifft er nur ganze Wörter.
- Synonyme: "Huhn" findet "Hähnchen", "Pasta" findet "Nudeln" (Liste
  `SEARCH_SYNONYMS`).
- Tippfehler werden erst verziehen, wenn sonst nichts passt: ab 4 Buchstaben
  ein Fehler je Wort, ab 8 zwei ("Auberine" findet "Aubergine").
- Passt keine Hauptzutat, wird im Rezepttitel gesucht. Rezepte ohne
  Hauptzutaten werden immer über den Titel gesucht.
- Die Treffer kommen nach Relevanz sortiert, die besten zuerst; bei gleicher
  Güte nach Titel. `limit` kürzt erst danach, `total` zählt alle Treffer.
  Ohne `q` bleibt es die Titelreihenfolge.

| Parameter | Pflicht | Bedeutung |
|---|---|---|
| `q` | nein | Suchtext, höchstens 200 Zeichen. Leer oder weggelassen: alle Rezepte. |
| `filter` | nein | `proteinRich`, `fiberRich`, `quick`. Mehrere als `filter=proteinRich,quick` oder `filter=proteinRich&filter=quick`. Mehrere Filter gelten zusammen (UND). |
| `limit` | nein | Ganze Zahl von 1 bis 20, Vorgabe 5. |

Die Filter rechnet `src/lib/kochbuch.ts`, mit denselben Grenzen wie auf der
Seite:

- `proteinRich`: mindestens 20 % der Energie aus Eiweiß (Eiweiß × 4 / kcal).
- `fiberRich`: mindestens 3 g Ballaststoffe pro 100 kcal.
- `quick`: Vorbereiten plus Kochen höchstens 30 Minuten.

Ein Rezept, dessen Wert unbekannt ist (keine Nährwerte, keine Zeiten), fällt
bei gesetztem Filter heraus.

Antwort `200`, mit Suchtext nach Relevanz, sonst nach Titel:

```json
{
  "total": 3,
  "recipes": [
    {
      "id": "8c1f…",
      "title": "Coq au Riesling",
      "mainIngredients": ["Hähnchen", "Kartoffel"],
      "totalMinutes": 90,
      "servings": 4
    }
  ]
}
```

- `total`: Zahl aller Treffer, auch über `limit` hinaus. So kann das Gerät
  sagen "ich habe zwölf gefunden, hier die ersten fünf".
- `mainIngredients`: höchstens drei, die wichtigste zuerst. Kann leer sein,
  solange das Rezept noch nicht eingeordnet ist.
- `totalMinutes`: `prepTime + cookTime`. `null`, wenn eine der beiden Zeiten
  fehlt.
- `servings`: Portionen, immer gesetzt.

Keine Treffer sind kein Fehler: `{"total": 0, "recipes": []}`.

Fehler `400`, zum Beispiel:

```json
{ "error": "unknown filter \"vegan\", allowed: proteinRich, fiberRich, quick" }
{ "error": "limit must be a whole number from 1 to 20" }
{ "error": "q must be at most 200 characters" }
```

Das ganze Rezept mit Zutaten und Schritten gibt es danach über
`GET /api/agent/recipes/{id}`.

## Ähnliche Rezepte

`GET /api/agent/recipes/{id}/similar`

Dieselbe Ähnlichkeit wie "Ähnlich wie dieses Rezept" auf der Rezeptseite
(`findSimilarRecipes` in `src/lib/recipes.ts`): Ähnlich ist ein Rezept, wenn
es dieselbe wichtigste Hauptzutat hat oder mindestens zwei Hauptzutaten mit
dem Rezept teilt. Höchstens 5, die ähnlichsten zuerst.

Antwort `200`, jedes Rezept in der Kurzform der Suche plus `shared`, den
gemeinsamen Hauptzutaten:

```json
{
  "recipes": [
    {
      "id": "4b7e…",
      "title": "Hähnchen-Curry",
      "mainIngredients": ["Hähnchen", "Kokosmilch"],
      "totalMinutes": 25,
      "servings": 2,
      "shared": ["Hähnchen"]
    }
  ]
}
```

`404 {"error": "Not found"}`, wenn es das Rezept in der Familie nicht gibt.

## Rezept lesen

`GET /api/agent/recipes/{id}`

Das vollständige Rezept mit Zutaten, Tags und Komponenten, so wie Prisma es
mit `RECIPE_INCLUDE` liefert (`src/lib/recipes.ts`). `404`, wenn es das
Rezept in der Familie nicht gibt. Die Zutaten kommen nach `position` sortiert, also in der
Reihenfolge, in der sie gespeichert wurden (#231, #340); `position` steht in jedem
Zutaten-Objekt.

## Rezept anlegen

`POST /api/agent/recipes`

Body nach `createRecipeSchema` (`src/lib/validators.ts`). Pflicht sind
`title`, `instructions` (Liste von Schritten) und `ingredients` (mindestens
eine Zutat mit `name`, `amount`, `unit`). Einheiten: `g`, `kg`, `ml`, `l`,
`stueck`, `el`, `tl`, `prise`, `bund`, `dose`, `packung`, `handvoll`,
`zweig`, `stiel`.

Eine Zutat kann eine `category` (Warengruppe) mitbringen. Ist sie unbekannt
oder fehlt sie, wird sie zu "Sonstiges"; abgelehnt wird das Rezept deswegen
nicht. Die Liste steht in `src/lib/categories.ts`. Eine schon vorhandene Zutat
behält ihre Warengruppe.

Antwort `201 {"id": "…", "title": "…"}`, bei ungültigem Body `400` mit den
Feldfehlern.

## Rezept ändern

`PUT /api/agent/recipes/{id}`

Body nach `updateRecipeSchema`: dieselben Felder wie beim Anlegen, alle
freiwillig, dazu `rating` (1 bis 5 oder `null`). Geschrieben wird nur, was im
Body steht. Gedacht für "mach das nochmal, aber mit Hähnchen", damit keine
zweite, fast gleiche Fassung entsteht.

`sourceUrl` lässt sich beim Ändern nicht setzen: Die Route ignoriert das Feld.

`description`, `prepTime` und `cookTime` nehmen auch `null` an: Damit wird das
Feld geleert. Weggelassen bleibt es, wie es ist. Für `category` in `ingredients`
gilt dasselbe wie beim Anlegen.

Antwort `200 {"id": "…", "title": "…"}`, `400` bei ungültigem Body, `404`
wenn es das Rezept in der Familie nicht gibt.

## Einkaufsliste lesen

`GET /api/agent/shopping`

Die neueste Einkaufsliste der Familie:

```json
{
  "id": "…",
  "name": "Woche 46",
  "items": [
    { "id": "…", "name": "Milch", "amount": "1", "unit": "l", "checked": false }
  ]
}
```

`checked: true` heißt eingekauft. Diese Zeilen bleiben in der Antwort, auch wenn
die App sie ausblendet, und eine offene Zeile nennt nur, was noch fehlt. Beim
Aktualisieren bleiben sie alle stehen. Eine neue Liste übernimmt davon nur, was
dieselben Gerichte noch brauchen, und nichts von Hand Eingetragenes.

`amount` ist ein String. `404 {"error": "No active list"}`, wenn die Familie
keine Liste hat.

## Artikel auf die Einkaufsliste

`POST /api/agent/shopping/items`

```json
{ "name": "Milch", "amount": 1, "unit": "l", "category": "Milchprodukte & Eier" }
```

Nur `name` ist Pflicht. Vorgaben: `amount` 1, `unit` `stueck`, `category` die
Standardkategorie. Es gibt keinen Modellaufruf. `name` darf höchstens 300 Zeichen
haben, wie Zutaten im Rezept. Bei einem längeren Namen antwortet die Route mit 400.
Eine unbekannte `category` speichert die Route als "Sonstiges".

Der Name geht zuerst durch die gespeicherte Zuordnung der Familie (#370). Kennt
die Familie `name` als Rohnamen aus einem Rezept, steht der Artikel unter dem
Einkaufsnamen, und die Antwort nennt diesen Namen. Dabei gilt:

- Knoblauchzehen werden zu Knollen aufgerundet (10 Zehen = 1 Knolle), ganze
  Knollen ebenfalls, jeweils nur bei Einheit `stueck`.
- Salz und Pfeffer aus der Zuordnung bekommen Menge 0 in `prise`, egal welche
  Menge und Einheit ankommt. Sie fallen so auf die Zeile aus dem Rezept.
- Ohne gespeicherte Zuordnung bleibt alles, wie es geschickt wurde.

Steht die Zutat schon offen in derselben Einheit auf der Liste (auch in
Singular oder Plural), wird die Menge addiert. EL, TL und ml zählen dabei als
eine Einheit (1 EL = 15 ml, 1 TL = 5 ml): Die Zeile zeigt ml, sobald ml dabei
ist, und TL, wenn nur EL und TL zusammenkommen. Alle anderen Einheiten bleiben
getrennte Zeilen. Findet sich keine passende Zeile, entsteht eine neue
(`addOrMergeItem` in `src/lib/shopping-merge.ts`). Felder und Statuscodes
ändern sich nicht.

Zweige und Stiele (`zweig`, `stiel`) werden ein Bund (#425). Die Menge spielt
keine Rolle. Die Antwort nennt die Zeile, wie sie auf der Liste steht: `name`,
`"amount": "1"` und `"unit": "bund"`. Steht die Zutat schon offen als Bund da,
bleibt die Liste unverändert, und die Antwort nennt diese Zeile mit ihrer Menge.
Auch dann ist der Status `201`. An der abweichenden `unit` erkennt der Aufrufer
die Umrechnung. Bei jeder anderen Einheit liest die Route keine Zweige aus dem
Namen: "Thymianzweige" mit `stueck` wird nicht zerlegt, das macht nur der
Rezept-Import. Die gespeicherte Zuordnung (oben) gilt weiterhin. Sie kann Name
und Menge ändern, etwa bei Knoblauchzehen. Bei Salz und Pfeffer ändert sie auch
die Einheit: Ein Name ohne Menge kommt als 0 `prise` zurück, auch wenn `zweig`
oder `stiel` geschickt wurde.

Steht schon eine Wochenplan-Zeile mit Bund da, merkt sie sich den Handeintrag.
Er bleibt auf der Liste, wenn das Gericht aus dem Plan fällt. Es kann ein Bund zu
viel auf der Liste stehen, ein Handeintrag geht dabei nicht verloren. Die Zeile
hält nämlich nicht fest, ob ihr Bund nur für Zweige steht. Kommt zu den Zweigen
noch ein Bund derselben Zutat, zählt es dazu.

Menge 0 ist die Ausnahme (#373): Ein Eintrag mit Menge 0 geht in einer offenen
Zeile derselben Zutat auf, egal in welcher Einheit. Eine Zeile mit Menge 0
nimmt Einheit und Menge eines neuen Eintrags an. Eine Zeile derselben
Einheitenklasse hat immer Vorrang. 1 Stück ist eine echte Menge und zählt
nicht dazu.

Antwort `201`:

```json
{ "id": "…", "name": "Milch", "amount": "1", "unit": "l", "listId": "…", "listName": "Woche 46" }
```

`400` bei ungültigem Body, `404 {"error": "No active list"}` ohne Liste.

## Tests

- `__tests__/api/agent-recipes-search.integration.test.ts`: Suche und
  ähnliche Rezepte, mit einem Block "Vertrag", der die Antwortform festhält.
- `__tests__/api/agent-recipes-update.integration.test.ts`: Lesen und Ändern.
- `__tests__/api/agent-shopping-items.integration.test.ts`: Einkaufsliste.
