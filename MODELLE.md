# Modelle

Welche KI-Modelle dieses Repo nutzt, wofür, und was auf dem Gerät wirklich läuft.
Die monatliche Routine „Monatscheck KI-Modelle“ liest diese Datei zuerst und gleicht sie
gegen den Code ab. Wer ein Modell wechselt, ändert diese Datei im selben PR; wer einen
Gerätewert in 1Password ändert, trägt ihn hier mit Datum nach.

Spalten: **Code** = Wert oder Default im Code, **Gerät** = was tatsächlich läuft
(1Password/Unit, mit Prüfdatum), **Denken** = thinking bzw. reasoning.effort.

Gerät: Railway. Die Modelle stehen fest in `src/lib/ai.ts` (`MODELS`), es gibt keine Umgebungsvariable dafür.

| Stelle (`MODELS.*` in `src/lib/ai.ts`) | Zweck | Anbieter | Code | Gerät | Denken |
|---|---|---|---|---|---|
| `generateRecipe` | Rezept aus einer Beschreibung erzeugen | Anthropic | `claude-sonnet-4-6` | wie Code | nicht gesetzt |
| `scanRecipeFromImage` | Rezept von einem Foto lesen | Anthropic | `claude-opus-4-7` | wie Code | nicht gesetzt |
| `extractRecipes` | Rezepte aus Webseite, Text oder PDF herauslösen (Import) | Anthropic | `claude-opus-4-7` | wie Code | nicht gesetzt |
| `translateRecipe` | Rezept übersetzen | Anthropic | `claude-opus-4-7` | wie Code | nicht gesetzt |
| `aggregateShoppingIngredients` | Zutaten mehrerer Rezepte zur Einkaufsliste zusammenfassen | Anthropic | `claude-sonnet-4-6` | wie Code | nicht gesetzt |
| `extractShoppingItems` | Einkaufsartikel aus freiem Text lesen | Anthropic | `claude-sonnet-4-6` | wie Code | nicht gesetzt |
| `estimateNutrition` | Nährwerte schätzen | Anthropic | `claude-sonnet-4-6` | wie Code | nicht gesetzt |
| `classifyComponents` | Zutatenliste eines Rezepts in Bestandteile gliedern (z. B. Teig, Füllung) | Anthropic | `claude-sonnet-4-6` | wie Code | nicht gesetzt |
| `normalizeIngredientNames` | Zutatennamen vereinheitlichen | Anthropic | `claude-haiku-5-5` | wie Code | aus |
| `categorizeIngredients` | Zutaten in Warengruppen einsortieren | Anthropic | `claude-haiku-5-5` | wie Code | aus |
| `identifyMainIngredients` | Hauptzutaten eines Rezepts für den Kochbuch-Index bestimmen | Anthropic | `claude-haiku-5-5` | wie Code | aus |
