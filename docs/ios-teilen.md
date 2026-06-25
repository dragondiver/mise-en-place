# Rezepte aufs iPhone teilen (iOS)

## Warum braucht es einen Kurzbefehl?

Mise en Place ist eine Web-App (PWA). Auf Android und Windows kann sich eine
solche App direkt ins Teilen-Menü eintragen (über das `share_target` im
Manifest). **iOS/Safari unterstützt das nicht** – eine zum Homescreen
hinzugefügte Web-App taucht im iOS-Teilen-Menü grundsätzlich nicht auf.

Der zuverlässige Weg auf dem iPhone ist ein **Apple-Kurzbefehl**. Er erscheint
im Teilen-Menü und öffnet die geteilte Rezept-URL direkt im Import der App.

Das Importziel ist bereits fertig: `GET /api/share?url=…` leitet auf
`/de/recipes/import?url=…` weiter und startet die Vorschau automatisch.

---

## Variante A: Kurzbefehl im Teilen-Menü (empfohlen)

Einmalig einrichten (ca. 1 Minute):

1. **App „Kurzbefehle"** öffnen → Tab **Kurzbefehle** → oben rechts **+**.
2. Auf **(i)** (Info) tippen → **„Bei Teilen-Sheet anzeigen"** aktivieren.
   - Unter **Empfangener Typ** nur **URLs** (und optional **Text**) auswählen.
3. Aktion hinzufügen → nach **„URLs öffnen"** suchen und hinzufügen.
4. Im Aktionstext den Block **„URLs"** (die Variable) zu einer kompletten
   Adresse ergänzen, sodass dort steht:

   ```
   https://DEINE-APP-URL/api/share?url=[Kurzbefehlseingabe]
   ```

   - `DEINE-APP-URL` durch die Adresse ersetzen, unter der du Mise en Place
     öffnest (z. B. `mise-en-place.vercel.app`).
   - `[Kurzbefehlseingabe]` ist die blaue Variable **Kurzbefehlseingabe**
     (über **Variable auswählen** einfügen). Sie enthält die geteilte URL.
5. Oben den Namen vergeben, z. B. **„In Mise en Place importieren"** → **Fertig**.

**Benutzen:** In Safari (oder einer anderen App) auf **Teilen** tippen →
nach unten scrollen → **„In Mise en Place importieren"**. Die App öffnet sich
und startet den Import automatisch.

> Tipp: Damit der Import direkt in der installierten App (statt im Browser-Tab)
> landet, sollte Mise en Place zum Homescreen hinzugefügt sein
> (Teilen → „Zum Home-Bildschirm").

---

## Variante B: Aus Zwischenablage einfügen (ohne Setup)

Wenn du keinen Kurzbefehl einrichten willst:

1. Auf der Rezept-Seite die **URL kopieren** (in Safari: Adressleiste gedrückt
   halten → Kopieren; oder Teilen → Kopieren).
2. Mise en Place öffnen → **Rezept importieren**.
3. Auf **„Link aus Zwischenablage einfügen"** tippen.
   - iOS fragt einmal um Erlaubnis zum Einfügen – bestätigen.
4. Die Vorschau startet automatisch.

---

## Fehlersuche

- **Kurzbefehl erscheint nicht im Teilen-Menü:** In den Kurzbefehl-Einstellungen
  prüfen, ob „Bei Teilen-Sheet anzeigen" aktiv ist und der empfangene Typ
  **URLs** umfasst.
- **Es öffnet sich der Browser statt der App:** App vorher zum Homescreen
  hinzufügen. iOS öffnet die installierte PWA dann bei passenden Links.
- **„Kein Link in der Zwischenablage gefunden":** Es war keine `http(s)://`-URL
  in der Zwischenablage – Rezept-Link erneut kopieren.
