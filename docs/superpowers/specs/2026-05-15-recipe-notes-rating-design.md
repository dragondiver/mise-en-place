# Recipe Notes & Rating

## Ziel

Familienmitglieder sollen Rezepte bewerten und kommentieren können — als gemeinsame Gedächtnisstütze ("mehr Knoblauch nächstes Mal") und um Favoriten zu priorisieren.

---

## Features

### Rating

- 1–5 Sterne, familienweit geteilt (ein Rating pro Rezept)
- Null = noch nicht bewertet
- Klick auf Stern → sofort gespeichert (kein Submit-Button)
- Sichtbar auf der Rezept-Detailseite (editierbar) und auf der RecipeCard (nur Anzeige)

### Notizen

- Mehrere Notizen pro Rezept möglich
- Jede Notiz gehört einem User: Name + Datum werden angezeigt
- Autor kann eigene Notiz löschen, fremde Notizen sind schreibgeschützt
- Sortierung: neueste zuerst

---

## Schema

### Recipe — neues Feld

```prisma
rating Int?   // 1–5, null = unbewertet
```

### Neues Modell RecipeNote

```prisma
model RecipeNote {
  id        String   @id @default(uuid())
  text      String
  createdAt DateTime @default(now())

  recipeId String
  recipe   Recipe @relation(fields: [recipeId], references: [id], onDelete: Cascade)
  userId   String
  user     User   @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([recipeId])
}
```

`Recipe` bekommt `notes RecipeNote[]`.
`User` bekommt `recipeNotes RecipeNote[]`.

---

## API

### Rating: bestehender PATCH `/api/recipes/:id`

Der bestehende PATCH-Handler akzeptiert bereits Felder aus `updateRecipeSchema`. Das Schema wird um `rating: z.number().int().min(1).max(5).nullable().optional()` erweitert.

### Notizen: neue Routes

**`POST /api/recipes/:id/notes`**
- Auth: `requireFamily` (User muss zur selben Familie gehören wie das Rezept)
- Body: `{ text: string }` (max. 2000 Zeichen)
- Erstellt `RecipeNote` mit `recipeId`, `userId`, `text`
- Response: die neue Notiz mit User-Name

**`DELETE /api/recipes/:id/notes/:noteId`**
- Auth: `requireAuth`
- Prüft: `note.userId === user.id` (nur eigene Notizen)
- Löscht die Notiz
- Response: `{ ok: true }`

---

## UI

### RecipeCard

- Sterne-Anzeige (read-only) unter dem Titel, nur wenn `rating !== null`
- 5 kleine Sterne-Icons, ausgefüllt bis zum Rating-Wert
- Keine Interaktion auf der Karte

### Recipe-Detailseite (`/recipes/:id`)

**Rating-Bereich** (unter Titel/Beschreibung, über Zutaten):
- 5 klickbare Sterne
- Hover-Effekt zeigt Vorschau
- Klick → optimistisches Update + PATCH-Request
- Kein separater Speichern-Button

**Notizen-Bereich** (am Ende der Seite, vor den Action-Buttons):
- Überschrift "Notizen"
- Liste der Notizen: `[Benutzername] · [Datum]` als Metazeile, darunter der Text
- Löschen-Button nur bei eigenen Notizen (kleines ×-Icon)
- Formular darunter: Textarea + "Hinzufügen"-Button
- Optimistisches Update: neue Notiz erscheint sofort, Rollback bei Fehler

---

## Dateien

| Datei | Aktion |
|-------|--------|
| `prisma/schema.prisma` | `rating Int?` zu `Recipe`, neues `RecipeNote`-Modell |
| `prisma/migrations/…` | Migration generieren |
| `src/lib/validators/recipe.ts` (oder wo `updateRecipeSchema` liegt) | `rating` zu Update-Schema hinzufügen |
| `src/app/api/recipes/[id]/route.ts` | PATCH: `rating` verarbeiten |
| `src/app/api/recipes/[id]/notes/route.ts` | Neue Datei: POST + DELETE |
| `src/app/[locale]/recipes/[id]/page.tsx` | Rating-Picker + Notizen-Bereich |
| `src/components/RecipeCard.tsx` | Sterne-Anzeige |
| `src/app/api/recipes/route.ts` (GET) | `rating` + `notes` in Response aufnehmen |
| `__tests__/api/recipe-notes.integration.test.ts` | Integration Tests für Notes-Routes |

---

## Nicht in Scope

- Notizen bearbeiten (nur erstellen/löschen)
- Rating-Verlauf / Durchschnitt mehrerer User-Ratings
- Benachrichtigungen bei neuer Notiz
- Sortierung/Filter der Rezeptliste nach Rating (separates Feature)
