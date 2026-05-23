# Smart Collections — Brainstorming

*2026-05-22 · Recherche + Vorschlag für auto-generierte Kochbücher*

## Leitplanke

Der User pflegt nichts manuell. **Collections = Queries, keine Listen.** Sobald wir "Drag-here-to-add" oder "Mark as favorite of folder" bauen, ist es das falsche Feature.

## Was machen die anderen?

| App | Manuelle Folders | Auto / Smart |
|---|---|---|
| **Paprika** | Hierarchische Kategorien (manuell) | 5 Built-in-Views: All, Favorites, Recent, Bookmarks, Pinned |
| **NYT Cooking** | Custom Folders im Recipe Box | "Recently Saved", "Recently Cooked", + 125 kuratierte Editor-Collections |
| **Mealime** | — | Filter-Chips: "Your Favorites", "Popular", "Recently Added", Kalorien-Range, Cuisine |
| **Apple Notes (iOS 26)** | Folders | **Smart Folders** auf Basis von Attributen (recent, shared, contains checklist) — Vorbild fürs Pattern |
| **Notion-Templates** | Tags + Multi-Select | Mehrere **Saved Views** auf derselben DB (Board, Calendar, Filter "vegetarian under 30min") |

**Muster, das überall funktioniert:** Wenige Built-in Smart-Views + freie Filter. Kuratierte manuelle Listen existieren nur dort, wo eine Redaktion sie pflegt (NYT). Für Family-Apps ist der Konsens: **Recent + Favorites + Popular + Recently Cooked** decken 80 %.

**UX-Pattern:** Filter-Chips über der Rezeptliste schlagen Sidebar/Tabs in jeder modernen App. Eigene "Collection-Pages" als Tiles existieren nur, wenn es visuelle Cover gibt.

---

## Vorschlag: 6 Smart Collections

### 1. "Zuletzt gekocht"
- **Query:** `mealPlan` einträge der letzten 30 Tage, gruppiert by Recipe, sortiert nach `cookedAt DESC`
- **Feld:** `mealPlan.cookedAt` (history-fähig)
- **Aktualisierung:** bei jedem Eintrag in den Kochverlauf
- **Warum lebt das ohne Pflege:** Datenquelle ist der MealPlan, der eh existiert.
- **Schwäche:** Wenn der User den MealPlan nicht nutzt, bleibt die Sammlung leer.

### 2. "Lieblinge der Familie"
- **Query:** `rating >= 4` ODER mind. 1 User hat favorisiert ODER ≥ 3× gekocht in den letzten 6 Monaten
- **Feld:** `rating`, `favorites`, `mealPlan` count
- **Aktualisierung:** mit jedem Rating / Favorit / Kochlog
- **Warum:** kombiniert 3 schwache Signale zu einem starken. Auto-promote nach Häufigkeit ist das, was NYT Cooking "Recently Cooked" gut macht.
- **Schwäche:** Schwellenwert tunen — bei 50 Rezepten ist alles drin, bei 500 zu eng.

### 3. "Schnell heute Abend" (≤ 30 Min)
- **Query:** `prepTime + cookTime <= 30` UND mind. eine Hauptkomponente (Pasta/Hauptgang)
- **Feld:** `prepTime`, `cookTime`, `components`
- **Aktualisierung:** statisch pro Rezept — neue Rezepte fallen automatisch rein/raus
- **Warum:** Mealime, Ollie und NYT haben das alle — wertvollste Frage in der 18-Uhr-Panik.
- **Schwäche:** Setzt korrekte Zeitangaben voraus. Bei AI-Import oft optimistisch.

### 4. "Saison: Mai" (Saisonale Zutaten)
- **Query:** Rezepte, deren `ingredients[].name` ≥ 2 Treffer in einer kuratierten Saison-Map für den aktuellen Monat hat (Spargel, Rhabarber, Erdbeere im Mai usw.)
- **Feld:** `ingredients.name` + einmalig im Code definierte `SEASON_MAP`
- **Aktualisierung:** automatisch am Monatsende — der gleiche Query liefert im Juni andere Treffer
- **Warum:** Echtes "Notizbuch in der Küche"-Gefühl. Eine kleine deutsche Saison-Tabelle (~80 Zutaten) reicht, ist statische Datei.
- **Schwäche:** Wartung der Saison-Map (1× im Jahr verfeinern). Vegetarier-Bias.

### 5. "Sonntags-Projekte" (Aufwendiges)
- **Query:** `cookTime >= 90` ODER `instructions.length >= 8` Steps ODER Multi-Komponenten-Rezept
- **Feld:** `cookTime`, `instructions`, `components`
- **Aktualisierung:** statisch pro Rezept
- **Warum:** Komplement zu "Schnell heute Abend". Ein User braucht beide Pole.
- **Schwäche:** Eher selten gebraucht — nice-to-have.

### 6. "Lange nicht gekocht"
- **Query:** Rezepte mit `mealPlan`-History, aber **kein** Eintrag in den letzten 120 Tagen
- **Feld:** `mealPlan.cookedAt`
- **Aktualisierung:** läuft permanent gegen das aktuelle Datum
- **Warum:** Killer-Feature gegen Routine-Müdigkeit. Niemand hat das wirklich gut umgesetzt.
- **Schwäche:** Funktioniert erst nach einigen Monaten Nutzung. Cold-start-Problem.

### (Nice-to-have, nicht im MVP)
- "Proteinreich" / "Wenig Kohlenhydrate" — Tags existieren bereits, könnten als Smart Chip sichtbar werden.
- "Aus dem Web importiert" — `source = 'imported'` als Filter, eher Diagnose als Collection.

---

## Triage: Wert vs. Aufwand

| Collection | Wert | Aufwand | Im MVP? |
|---|---|---|---|
| Zuletzt gekocht | hoch | niedrig | **ja** |
| Lieblinge | hoch | mittel (Threshold tunen) | **ja** |
| Schnell heute Abend | hoch | niedrig | **ja** |
| Saison | hoch | mittel (Map pflegen) | später |
| Sonntags-Projekte | mittel | niedrig | später |
| Lange nicht gekocht | hoch | niedrig | **ja, wenn Daten da sind** |

**Minimum Viable Launch:** Die drei Fett-Markierten. Reine Query-Funktionen, kein Schema-Change. Eine API-Route `GET /api/collections/:slug` mit hartcodierten Queries genügt.

---

## UX-Skizze

Kein eigener Bereich, keine neue Top-Level-Navigation. Stattdessen:

- **Startseite:** Drei Kacheln über der Rezeptliste — "Zuletzt gekocht · 8", "Lieblinge · 14", "Schnell heute Abend · 22". Klick → gefilterte Rezeptliste mit Chip am Kopf ("Schnell heute Abend ✕").
- **Rezeptliste:** Die Filter-Chips, die heute schon existieren (Tags, Kategorien), bekommen am Anfang der Reihe drei "Smart"-Chips mit dezent anderem Stil (etwas weicher, eventuell mit `lavender` getönt).
- **Kein Tab, keine Sidebar.** Collections sind Lesezeichen ins gleiche Material, nicht neue Räume.

Das passt zum Notizbuch-Gefühl: Man blättert nicht in eine andere Sektion, man legt einen Finger zwischen die Seiten.

---

## Empfehlung

1. **MVP in einem Sprint:** "Zuletzt gekocht", "Lieblinge der Familie", "Schnell heute Abend" als drei Kacheln auf der Startseite + Chip-Filter in der Rezeptliste. Reine Read-API, keine Migration nötig.
2. **Nach 2 Wochen Nutzung beobachten:** Klick-Rate pro Kachel. Wenn "Lieblinge" tot ist → Threshold lockern. Wenn alle drei stark sind → "Lange nicht gekocht" und "Saison" nachschieben.
3. **Saison als Stretch-Goal:** Klein anfangen — 6 typische Mai-Zutaten reichen, um zu sehen ob das Feature überhaupt zündet. Wenn ja, ausbauen.

Was wir **nicht** bauen: kein "Eigene Collections anlegen"-Button. Sobald das existiert, wird die App zu Paprika. Wir wollen Apple Notes' Smart Folders, nicht Finder-Ordner.
