# Recipe Source Storage

## Ziel

Die Originalquelle eines Rezepts (Web-URL, PDF, Foto) wird am Rezept gespeichert und ist auf der Detailseite als Link abrufbar — damit die Familie jederzeit zum Original zurücknavigieren kann.

---

## Features

- Bei URL-Import: gescrapte URL wird als Quelle gespeichert
- Bei PDF/Foto-Import: R2-URL der hochgeladenen Datei wird als Quelle gespeichert
- Bei manuellem Erstellen: optionales "Quelle"-Textfeld im Formular
- Detail-Seite: Link `↗ Originalquelle` erscheint wenn Quelle vorhanden (öffnet im Browser-Tab)
- Nicht editierbar nach Erstellung

---

## Schema

### Recipe — neues Feld

```prisma
sourceUrl String?
```

---

## API

### `createRecipeSchema` in `src/lib/validators.ts`

```typescript
sourceUrl: z.string().optional(),
```

Kein `.url()`-Zwang — manuelle Eingaben müssen kein `https://` haben. Der POST-Handler benötigt keine Änderung: `sourceUrl` fließt automatisch durch.

### `POST /api/recipes/import/pdf` — Response erweitern

Aktuell gibt der Endpoint nur `{ recipes: ScrapedRecipe[] }` zurück. Die R2-`publicUrl` der hochgeladenen Datei geht verloren.

**Neu:** Response wird zu `{ recipes: ScrapedRecipe[], sourceUrl: string }` erweitert. Die `publicUrl` aus dem R2-Upload wird im Handler zwischengespeichert und zurückgegeben.

---

## UI

### Import-Seite (`/recipes/import`)

**URL-Tab:** Beim Speichern eines Rezepts wird `sourceUrl: url` (der `url`-State) mitgeschickt.

**PDF-Tab:** Nach dem PDF-Upload speichert die Seite `sourceUrl` aus der API-Response. Beim Speichern eines Rezepts wird `sourceUrl` mitgeschickt.

### Neues Rezept (`RecipeForm.tsx`)

Optionales Textfeld nach dem Instructions-Block, vor den Buttons:

```
Quelle (optional)
[________________________]
z.B. https://... oder Kochbuch "Ottolenghi Simple" S. 42
```

Feldname: `sourceUrl`. Placeholder gibt Hinweis auf beide Formate (URL oder Freitext).

### Recipe-Detailseite

In der Metazeile (neben Kochzeit) erscheint wenn `sourceUrl` gesetzt:

```tsx
<a href={sourceUrl} target="_blank" rel="noopener noreferrer">
  ↗ Originalquelle
</a>
```

Der Link öffnet im neuen Tab. Kein Unterschied zwischen Web-URL, PDF-Link oder Freitext — der Browser entscheidet was er damit macht.

---

## Dateien

| Datei | Aktion |
|-------|--------|
| `prisma/schema.prisma` | `sourceUrl String?` zu `Recipe` hinzufügen |
| `prisma/migrations/…` | Migration generieren |
| `src/lib/validators.ts` | `sourceUrl: z.string().optional()` zu `createRecipeSchema` |
| `src/app/api/recipes/import/pdf/route.ts` | `sourceUrl` (R2 publicUrl) in Response aufnehmen |
| `src/app/[locale]/recipes/import/page.tsx` | `sourceUrl` beim Speichern mitschicken (URL-Tab + PDF-Tab) |
| `src/components/RecipeForm.tsx` | Optionales "Quelle"-Textfeld hinzufügen |
| `src/app/[locale]/recipes/[id]/page.tsx` | `sourceUrl` in `RecipeDetail`-Typ + Link in Metazeile |
| `src/app/api/recipes/[id]/route.ts` (GET) | `sourceUrl` ist Scalar — automatisch in Response |

---

## Nicht in Scope

- Editierbarkeit nach Erstellung
- Typ-Labels (Web / PDF / Foto)
- Inline-Viewer (Phase 2)
- Validierung ob `sourceUrl` eine gültige URL ist
