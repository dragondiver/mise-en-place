# Modelle

Welche KI-Modelle dieses Repo nutzt, wofür, und was auf dem Gerät wirklich läuft.
Die monatliche Routine „Monatscheck KI-Modelle“ liest diese Datei zuerst und gleicht sie
gegen den Code ab. Wer ein Modell wechselt, ändert diese Datei im selben PR; wer einen
Gerätewert in 1Password ändert, trägt ihn hier mit Datum nach.

Spalten: **Code** = Wert oder Default im Code, **Gerät** = was tatsächlich läuft
(1Password/Unit, mit Prüfdatum), **Denken** = thinking bzw. reasoning.effort.

Gerät: Railway. Die Modelle stehen fest in `src/lib/ai.ts` (`MODELS`, effort in `EFFORT`), es gibt keine Umgebungsvariable dafür.

Opus 5.5 und Sonnet 5.5 denken immer mit, abschalten gibt einen 400. Sie laufen über `client.beta.messages` mit
`fallbacks: "default"` (Beta `server-side-fallback-2026-07-01`): lehnt ein Sicherheitsfilter ab, versucht die API
selbst ein Ersatzmodell. Die Sonnet-Aufrufe geben ein JSON-Schema mit (`output_config.format`), sonst
schreibt Sonnet 5.5 bei `low` manchmal Rechenwege vor das JSON. Die Opus-Aufrufe laufen ohne Schema.
Umgestellt am 15.11.2026, Messung alt gegen neu in der PR-Beschreibung.

| Stelle (`MODELS.*` in `src/lib/ai.ts`) | Zweck | Anbieter | Code | Gerät | Denken |
|---|---|---|---|---|---|
| `generateRecipe` | Rezept aus einer Beschreibung erzeugen | Anthropic | `claude-sonnet-5-5` | wie Code | adaptiv, effort `low` |
| `scanRecipeFromImage` | Rezept von einem Foto lesen | Anthropic | `claude-opus-5-5` | wie Code | adaptiv, effort `low` |
| `extractRecipes` | Rezepte aus Webseite, Text oder PDF herauslösen (Import) | Anthropic | `claude-opus-5-5` | wie Code | adaptiv, effort `low` |
| `translateRecipe` | Rezept übersetzen | Anthropic | `claude-opus-5-5` | wie Code | adaptiv, effort `low` |
| `extractShoppingItems` | Einkaufszettel von einem Foto lesen (auch handschriftlich) | Anthropic | `claude-sonnet-5-5` | wie Code | adaptiv, effort `low` |
| `estimateNutrition` | Nährwerte schätzen | Anthropic | `claude-sonnet-5-5` | wie Code | adaptiv, effort `low` |
| `classifyComponents` | Zutatenliste eines Rezepts in Bestandteile gliedern (z. B. Teig, Füllung) | Anthropic | `claude-sonnet-5-5` | wie Code | adaptiv, effort `low` |
| `assignShoppingNames` | Rohnamen von Zutaten einmal einem Einkaufsnamen zuordnen (gespeichert je Familie) | Anthropic | `claude-haiku-5-5` | wie Code | aus |
| `categorizeIngredients` | Zutaten in Warengruppen einsortieren | Anthropic | `claude-haiku-5-5` | wie Code | aus |
| `identifyMainIngredients` | Hauptzutaten eines Rezepts für den Kochbuch-Index bestimmen | Anthropic | `claude-haiku-5-5` | wie Code | aus |
| `profileRecipe` | Küche, Diät und Saison eines Rezepts für die Kochbuch-Filter beurteilen (#157) | Anthropic | `claude-haiku-5-5` | wie Code | aus |
| `assignStepIngredients` | Zutaten je Schritt für die Koch-Ansicht zuordnen | Anthropic | `claude-haiku-5-5` | wie Code | aus |

## Werkzeuge (kein Laufzeitcode)

| Stelle | Zweck | Anbieter | Code | Gerät | Denken |
|---|---|---|---|---|---|
| `scripts/schaufenster/bilder.py` `MODELL` | Rezeptfotos der Schaufenster-Familie für die Projektseite (#264), nur von Hand und mit `OPENAI_API_KEY` aus der rundfunk-`.env` | OpenAI Bild-API | `gpt-image-2.6-sunburst` | – | – |

Der Name ist von kuechen-display übernommen (`werkzeuge/wetter_bilder.py` und dessen `MODELLE.md`, dort seit 15.11.2026). Am 29.11.2026 mit dem Schlüssel aus rundfunk gegen die Modell-API geprüft: `models.retrieve("gpt-image-2.6-sunburst")` antwortet mit genau dieser ID. Die zehn eingecheckten Fotos entstanden am 29.11.2026 mit diesem Namen; die Bild-Antwort enthält keinen Modellnamen, die Zuordnung stützt sich also auf den Aufruf, nicht auf die Antwort.
