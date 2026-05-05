# Jina Fallback + Import-Status Design

**Goal:** Wenn der direkte URL-Fetch durch Bot-Schutz blockiert wird (4xx) und die KI-Extraktion aus dem Error-HTML scheitert, wird automatisch Jina Reader als Fallback probiert. Der Import-Preview zeigt an, ob Jina genutzt wurde und ob ein Bild verfügbar ist.

**Architecture:** `scrapeRecipesFromUrl` bekommt eine neue Rückgabe `{ recipes, via }`. Die Jina-Logik sitzt als letzter Fallback am Ende des Error-Pfads. Die API-Route leitet `via` weiter. Das Import-UI zeigt ein kontextuelles Banner + "Kein Bild"-Chip pro Karte.

**Tech Stack:** Next.js App Router, TypeScript, Jina Reader API (kostenlos, kein Auth), next-intl

---

## Jina Reader Integration

**Endpunkt:** `https://r.jina.ai/{encodedUrl}`  
Keine Auth, kein API-Key. Gibt Markdown zurück. Ratelimit: 20 RPM (reicht für manuellen Import-Gebrauch).

**Bild-Extraktion aus Jina-Markdown:** Regex auf ersten `https://`-Bildlink in Markdown (`![...](https://...)`) → als `ogImage`-Fallback verwenden.

**Fallback-Reihenfolge in `scrapeRecipesFromUrl`:**
1. Direkter Fetch → JSON-LD → AI (bereits implementiert)
2. **Neu:** Wenn alles fehlschlug und Status 4xx → Jina-Fetch → AI auf Jina-Markdown
3. Kein Ergebnis → Fehler wie bisher

---

## Rückgabetyp

`scrapeRecipesFromUrl` gibt neu zurück:
```ts
export type ScrapeResult = {
  recipes: ScrapedRecipe[];
  via: "direct" | "jina";
};
```

Alle bestehenden Aufrufer (nur `/api/recipes/import/preview`) werden angepasst.

---

## API-Route

`POST /api/recipes/import/preview` gibt neu zurück:
```ts
{ recipes: ScrapedRecipe[], via: "direct" | "jina" }
```

---

## UI — Import-Preview

**Jina-Banner** (nur wenn `via === "jina"`):
```
⚠ Direktzugriff blockiert — Rezept über Jina Reader importiert
```
Gelber Hinweis-Block unterhalb der Tab-Leiste, oberhalb der Rezept-Cards. Erscheint nur bei `via === "jina"`, sonst unsichtbar.

**"Kein Bild"-Chip** (pro Rezept-Card ohne `imageUrl`):
Kleiner grauer Chip `Kein Bild` neben dem Rezepttitel, wenn `!recipe.imageUrl`. Informiert den Nutzer ohne Alarmierung.

---

## Tests

**Unit-Tests** (`__tests__/lib/recipe-scraper.test.ts`):
- `scrapeRecipesFromUrl` gibt `via: "direct"` bei erfolgreichem Direktzugriff zurück
- `scrapeRecipesFromUrl` gibt `via: "jina"` wenn Jina-Fallback genutzt wurde

**Integration-Tests** (`__tests__/api/recipes-import-preview.integration.test.ts`):
- Route gibt `via` im Response-Body zurück
- Bei erfolgreichem Scrape: `via: "direct"`

---

## File Map

| Datei | Aktion | Zweck |
|-------|--------|-------|
| `src/lib/recipe-scraper.ts` | Ändern | `ScrapeResult`-Typ, Jina-Fallback, Bildextraktion aus Markdown |
| `src/app/api/recipes/import/preview/route.ts` | Ändern | `via` weiterleiten |
| `src/app/[locale]/recipes/import/page.tsx` | Ändern | Jina-Banner + "Kein Bild"-Chip |
| `messages/de.json` + `messages/en.json` | Ändern | Übersetzungen für Banner und Chip |
| `__tests__/lib/recipe-scraper.test.ts` | Ändern | Unit-Tests für `via`-Rückgabe |
| `__tests__/api/recipes-import-preview.integration.test.ts` | Ändern | Integration-Test für `via` im Response |
