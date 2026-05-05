# Shopping List Scan Feature Design

**Goal:** Nutzer können eine handgeschriebene Einkaufsliste fotografieren. Die erkannten Items werden nach einer Vorschau zur einzigen aktiven Einkaufsliste hinzugefügt. Zusätzlich wird die Liste automatisch aktualisiert, wenn neue Mahlzeiten im relevanten Zeitraum geplant werden.

**Architecture:** Neuer `POST /api/shopping/scan` Endpunkt ruft Claude Vision auf und gibt erkannte Items zurück. Das Hinzufügen zur Liste erfolgt über den bestehenden `POST /api/shopping/{id}/items` Endpunkt. `generateItemsForList()` wird in `src/lib/shopping.ts` extrahiert und vom Mahlzeiten-Endpunkt für den Auto-Refresh verwendet. Die "nur eine Liste"-Regel wird im `POST /api/shopping` Endpunkt durch Löschen der alten Liste erzwungen.

**Tech Stack:** Next.js App Router, TypeScript, Prisma, Anthropic Claude (Vision), Zod, Vitest, Playwright

---

## Datenmodell

Keine Schemaänderung erforderlich. Das bestehende Modell deckt alle Anforderungen ab:

- `ShoppingItem.isManual = true` für gescannte und manuell hinzugefügte Items — diese bleiben beim Auto-Refresh erhalten.
- `ShoppingItem.isManual = false` für KI-generierte Items aus Mahlzeiten — diese werden beim Refresh ersetzt.
- **Nur eine Liste pro Familie**: `POST /api/shopping` löscht vor dem Erstellen alle bestehenden Listen der Familie (Items werden via Cascade gelöscht).

---

## Scan-Endpunkt

**`POST /api/shopping/scan`**

Request-Body:
```ts
{
  imageBase64: string;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
  language?: string; // "de" | "en", default "de"
}
```

Response (200):
```ts
{
  items: Array<{
    name: string;
    amount: number;    // default 1 wenn nicht erkennbar
    unit: string;      // eine der gültigen App-Einheiten, default "stueck"
  }>
}
```

Fehler: 400 (ungültige Eingabe), 401 (nicht authentifiziert), 502 (Claude-Fehler).

**`extractShoppingItemsWithAI(imageBase64, mediaType, language)`** in `src/lib/ai.ts`:

Claude wird angewiesen, Einheiten auf die gültigen App-Einheiten zu mappen (`g`, `kg`, `ml`, `l`, `stueck`, `el`, `tl`, `prise`, `bund`, `dose`, `packung`). Items ohne erkennbare Menge erhalten `amount: 1, unit: "stueck"`. Gibt `ScannedItem[]` zurück, leeres Array bei keinen erkannten Items.

Der Endpunkt braucht keine `listId` — er extrahiert nur Items. Das Hinzufügen zur Liste übernimmt der Client.

---

## Auto-Refresh bei Mahlzeitenänderung

`generateItemsForList()` wird aus `src/app/api/shopping/route.ts` nach **`src/lib/shopping.ts`** extrahiert, damit sie von mehreren Endpunkten importiert werden kann.

**Trigger**: In den MealPlan-Endpunkten (POST, PATCH, DELETE) wird nach dem Speichern geprüft:
1. Hat die Familie eine aktive Einkaufsliste?
2. Liegt `meal.date` im Intervall `[list.startDate, list.endDate]`?
3. Wenn ja → `generateItemsForList()` fire-and-forget (kein `await` im Response-Pfad)

Beim Refresh werden die alten `isManual: false` Items gelöscht und durch neu generierte ersetzt. `isManual: true` Items (gescannte, manuelle) bleiben erhalten.

Fehler beim Refresh werden nur geloggt (`console.error`), nicht an den Client weitergegeben.

---

## UI

### Scan-Button

In `ShoppingListView`, im Header jeder Liste neben den bestehenden Refresh- und Löschen-Buttons:
- Kamera-Icon-Button
- Darunter ein verstecktes `<input type="file" accept="image/*" capture="environment">`
- Mobile: öffnet Kamera-App direkt; Desktop: öffnet Datei-Dialog
- Nur sichtbar wenn eine Liste existiert; wenn keine Liste existiert, ist der Button nicht vorhanden

### Vorschau-Modal

Ablauf:
1. Nutzer wählt Bild → Base64-Encoding im Client → `POST /api/shopping/scan`
2. Während des Uploads: Spinner/Loading-State im Button
3. Nach Antwort: Modal öffnet sich mit erkannten Items
4. Jedes Item: bearbeitbare Felder für Name, Menge, Einheit; Item kann einzeln gelöscht werden
5. "Alle hinzufügen"-Button: ruft `POST /api/shopping/{id}/items` für jedes Item nacheinander auf
6. Während des Hinzufügens: Button deaktiviert, Ladeindikator
7. Nach Erfolg: Modal schließt sich, Liste wird neu geladen

### Fehlerfälle

| Szenario | Verhalten |
|----------|-----------|
| Scan ohne aktive Liste | Scan-Button nicht sichtbar (Button erscheint nur bei vorhandener Liste) |
| Scan-API-Fehler (502) | Fehlermeldung im Modal |
| Einzelnes Item kann nicht hinzugefügt werden | Item rot markiert, Rest wird trotzdem hinzugefügt |
| Keine Items erkannt | Modal zeigt leeren Zustand mit Hinweis |

---

## Tests

**Unit-Tests** (`__tests__/lib/shopping.test.ts`):
- `generateItemsForList` korrekt exportiert und funktionsfähig

**Integration-Tests** (`__tests__/api/shopping-scan.integration.test.ts`):
- `POST /api/shopping/scan` — gültige Eingabe → 200 + Items
- `POST /api/shopping/scan` — fehlende imageBase64 → 400
- `POST /api/shopping/scan` — nicht authentifiziert → 401
- `POST /api/shopping/scan` — Claude-Fehler → 502
- `POST /api/shopping` — löscht bestehende Liste vor Erstellung (nur eine Liste)

**Integration-Tests MealPlan** (`__tests__/api/meal-plan.integration.test.ts`):
- Mahlzeit im Listenbereich hinzugefügt → Auto-Refresh wird getriggert (via Mock)

**E2E-Tests** (`e2e/shopping-scan.spec.ts`):
- Scan-Button erscheint wenn Liste existiert
- Scan-Button nicht sichtbar wenn keine Liste existiert
- Nach Bild-Upload erscheint Vorschau-Modal mit Items
- "Alle hinzufügen" fügt Items zur Liste hinzu und schließt Modal

---

## File Map

| Datei | Aktion | Zweck |
|-------|--------|-------|
| `src/lib/shopping.ts` | Erstellen | `generateItemsForList` extrahiert aus shopping/route.ts |
| `src/lib/ai.ts` | Erweitern | `extractShoppingItemsWithAI` hinzufügen |
| `src/app/api/shopping/route.ts` | Ändern | `generateItemsForList` importieren statt inline; POST löscht alte Listen |
| `src/app/api/shopping/scan/route.ts` | Erstellen | POST-Endpunkt für Bild-Scan |
| `src/app/api/meal-plan/route.ts` | Ändern | Auto-Refresh fire-and-forget nach Mahlzeit-Mutation |
| `src/components/ShoppingListView.tsx` | Ändern | Scan-Button + Vorschau-Modal |
| `messages/de.json` | Ändern | Übersetzungen für Scan-Feature |
| `messages/en.json` | Ändern | Englische Übersetzungen |
| `__tests__/lib/shopping.test.ts` | Erstellen | Unit-Tests für extrahierte Funktion |
| `__tests__/api/shopping-scan.integration.test.ts` | Erstellen | Integration-Tests Scan-Endpunkt |
| `e2e/shopping-scan.spec.ts` | Erstellen | E2E-Tests Scan-Flow |
