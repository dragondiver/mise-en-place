# Shopping List: Manuelle Items beim Generieren erhalten

## Ziel

Wenn eine neue Einkaufsliste generiert wird (POST `/api/shopping`), gehen manuelle Items verloren, die der User heute hinzugefügt hat. Das ist frustrierend beim Planen: Man fügt Milch und Kaffee hinzu, ändert den Speiseplan, klickt "Neu generieren" — und die manuellen Items sind weg.

**Gewünschtes Verhalten:**
- Manuelle Items von heute (nicht abgehakt) überleben eine Neugenerierung
- Abgehakte Items: weg (erledigt)
- Items vom Vortag oder älter: weg (neue Planungseinheit)

---

## Architektur

### Schema-Änderung

`createdAt DateTime @default(now())` wird zu `ShoppingItem` hinzugefügt.

```prisma
model ShoppingItem {
  id         String   @id @default(uuid())
  amount     Decimal
  unit       Unit
  checked    Boolean  @default(false)
  isManual   Boolean  @default(false)
  createdAt  DateTime @default(now())

  shoppingListId String
  shoppingList   ShoppingList @relation(fields: [shoppingListId], references: [id], onDelete: Cascade)
  ingredientId   String
  ingredient     Ingredient   @relation(fields: [ingredientId], references: [id])
}
```

Migration ist non-breaking: bestehende Rows erhalten den Migrationszeitpunkt als `createdAt` — unkritisch, da der Wert nur für zukünftige Generierungen relevant ist.

### API-Änderung: POST `/api/shopping`

Die Logik in `src/app/api/shopping/route.ts` wird erweitert:

**Vor dem Löschen der alten Liste:**
1. Aktuelle Liste der Familie laden (falls vorhanden)
2. Alle Items filtern: `isManual: true AND checked: false AND createdAt >= heute 00:00 UTC`
3. Diese Items als Zwischenspeicher halten (ingredientId, amount, unit)

**Nach dem Erstellen der neuen Liste + generierten Items:**
4. Gesammelte manuelle Items in die neue Liste re-inserieren (`isManual: true`, neue IDs)

### PATCH `/api/shopping?id=` — unverändert

Das PATCH bewahrt manuelle Items bereits (`isManual: true` wird beim Refresh nicht gelöscht). Keine Änderung nötig.

---

## Grenzfälle

| Fall | Verhalten |
|------|-----------|
| Manuelles Item heute hinzugefügt, nicht abgehakt | Wird in neue Liste übertragen |
| Manuelles Item heute hinzugefügt, abgehakt | Bleibt weg (erledigt) |
| Manuelles Item von gestern oder älter | Bleibt weg (neuer Tag = Neustart) |
| Keine alte Liste vorhanden | Nichts zu übertragen, normaler Flow |
| Generiertes Item (`isManual: false`) | Wird nie übertragen |
| Zeitzone | "Heute" = `>= Tagesbeginn 00:00 UTC` — konsistent mit bestehendem Date-Handling |

---

## Dateien

| Datei | Aktion |
|-------|--------|
| `prisma/schema.prisma` | `createdAt` zu `ShoppingItem` hinzufügen |
| `prisma/migrations/…` | Migration generieren |
| `src/app/api/shopping/route.ts` | POST-Handler: manuelle Items vor Löschen sammeln, nach Erstellen re-inserieren |
| `__tests__/api/shopping.integration.test.ts` | Neue Testfälle für das Persist-Verhalten |

---

## Tests

**Neuer Integrationstest in `__tests__/api/shopping.integration.test.ts`:**

- POST generiert Liste → manuelle Items hinzufügen → erneut POST → Items sind in neuer Liste vorhanden
- POST generiert Liste → manuelle Items abgehakt → erneut POST → Items fehlen in neuer Liste
- POST generiert Liste → manuelle Items von gestern (simuliert über `createdAt`) → erneut POST → Items fehlen in neuer Liste
- Generierte Items (`isManual: false`) überleben POST nie

---

## Nicht in Scope

- UI-Änderungen (kein visueller Hinweis nötig — das Verhalten ist implizit)
- PATCH-Verhalten (bereits korrekt)
- Mehrere Listen pro Familie
