# Schaufenster-Familie und Screenshots

Stand 29.11.2026, Festlegungen in [#264](https://github.com/dragondiver/mise-en-place/issues/264).

Für die Projektseite braucht es Bilder der App, die weder Namen aus der Familie noch eigene Rezepte
zeigen. Sie entstehen lokal aus einer erfundenen Familie in der Wegwerf-Datenbank `mise_test`.
Voraussetzungen: Docker, Node mit installierten Abhängigkeiten (`npm ci`), `uv`, für die iPhone-Bilder Xcode mit
iOS-Simulator sowie `jq`, `curl` und `timeout` (macOS: `brew install coreutils`, falls `timeout` fehlt).

Alles liegt in `scripts/schaufenster/`:

| Datei | Zweck |
|---|---|
| `seed.ts` | legt zwei erfundene Familien an (deutsch und englisch), je zehn Rezepte, Wochenplan, Einkaufsliste |
| `rezepte.ts` | die Rezepte, auf Deutsch und Englisch |
| `bilder.py` | erzeugt die Rezeptfotos über die OpenAI-Bild-API (kostet Geld) |
| `bilder/*.jpg` | die fertigen Fotos, im Git |
| `bilder-server.ts` | liefert die Fotos auf `http://localhost:3100` aus |
| `pruefung.ts` | prüft, dass `DATABASE_URL` die Wegwerf-Datenbank auf localhost ist (Seed und Screenshots) |
| `webp.ts` | speichert die Screenshots als WebP |
| `screenshots.ts` | Web- und Küchen-Display-Bilder mit Playwright |
| `iphone.sh` | iPhone-Bilder aus Safari im iOS-Simulator |

Ergebnis: `docs/projekt/bilder/`. Alle Befehle im Repo-Wurzelverzeichnis (`cd ~/Development/mise-en-place`).

## Was das Seed anlegt

- **Familie Lindner** (Mara und Jonas Lindner, E-Mail `…@schaufenster.example`) mit deutschen Rezepten.
- **The Marlowe Family** (Nora und Ben Marlowe) mit denselben zehn Gerichten auf Englisch. Die zweite Familie gibt es,
  damit die englischen Bilder keine deutschen Rezepte zeigen.
- Je Familie: zehn Rezepte mit Foto, Zutaten, Schritten, Tags und Nährwerten, ein Wochenplan ab heute, eine
  Einkaufsliste mit 15 Posten (vier abgehakt, drei von Hand ergänzt) und einige Favoriten.

Die Namen, E-Mail-Adressen und Nährwerte sind erfunden.

Ein zweiter Lauf setzt beide Familien auf denselben Stand zurück: Rezepte, Wochenplan und Einkaufsliste werden
gelöscht und neu angelegt, nichts entsteht doppelt. Der Wochenplan beginnt immer heute, die Bilder zeigen also
das Datum des Aufnahmetags.

## Datenbank

```bash
docker compose up -d db
export DB="postgresql://postgres:postgres@localhost:5432/mise_test"
DATABASE_URL="$DB" npx prisma migrate deploy
DATABASE_URL="$DB" npx tsx scripts/schaufenster/seed.ts
```

Das Seed bricht ab, wenn `DATABASE_URL` nicht auf die Datenbank `mise_test` auf `localhost` (`localhost`, `127.0.0.1`,
`::1`) zeigt. Die Prüfung in `pruefung.ts` liest die URL mit `pg-connection-string`, also so, wie der Treiber sie
nimmt, und lehnt `?host=`, `?hostaddr=` und `?port=` in der Query sowie Socket-Pfade ab; den Datenbanknamen
vergleicht sie mit `E2E_DATABASE_NAME` aus `src/lib/test-auth.ts`. Ein Test dafür liegt in
`__tests__/lib/schaufenster-pruefung.test.ts`. Gegen Railway oder eine andere Datenbank verändert das Seed nichts. Die Prüfung sieht nur die URL, nicht den Port: Ein SSH-Tunnel, der `localhost:5432` auf eine fremde Datenbank namens `mise_test` umleitet, würde sie umgehen. Am Ende der Arbeit: `docker compose down -v` wirft die Daten weg.

## Rezeptfotos erzeugen

Die zehn fertigen Fotos liegen im Git. Dieser Schritt ist nur nötig, wenn Rezepte oder der Look sich ändern.

**Er kostet Geld:** zehn Bilder in Qualität `medium` über die OpenAI-Bild-API. Der Preis je Bild ist nicht gemessen
(das Skript protokolliert keine Kosten). Der Lauf dauert gut zwei Minuten. Wer nur einzelne Bilder neu braucht, nimmt `--nur`.

Der Schlüssel `OPENAI_API_KEY` steht in der von 1Password eingebundenen `.env` von rundfunk. Er wird nur mit
`--env-file` an den Prozess gegeben und nie ins Repo geschrieben.

```bash
# Probelauf, kostet nichts, zeigt die Prompts
uv run scripts/schaufenster/bilder.py --probe

# alle Bilder
uv run --env-file ../rundfunk/.env scripts/schaufenster/bilder.py

# einzelne Bilder neu
uv run --env-file ../rundfunk/.env scripts/schaufenster/bilder.py --nur shakshuka pfannkuchen
```

Ergebnis: `scripts/schaufenster/bilder/<name>.jpg`, 1200 × 800, je unter 300 KB. Alle Prompts teilen einen Look
(schräg von oben, Tageslicht von links, heller Eichentisch, Leinentuch, keine Menschen, kein Text). Die Bilder
anschauen und missratene einzeln neu erzeugen. Eine neue Rezeptidee braucht einen Eintrag in `GERICHTE` in
`bilder.py` und in `rezepte.ts`.

Die Fotos kommen nicht über den Bildweg der App in die Rezepte. Das Seed trägt Adressen wie
`http://localhost:3100/shakshuka.jpg` ein, und `bilder-server.ts` liefert sie aus. So bleibt der Produktcode
unverändert. Die Rezepte in der Wegwerf-Datenbank zeigen ihre Bilder deshalb nur, solange dieser Server läuft.

## Web- und Küchen-Display-Bilder

```bash
export DB="postgresql://postgres:postgres@localhost:5432/mise_test"
AUTH_SECRET=ci-dummy-secret-not-for-production DATABASE_URL="$DB" \
  npx tsx scripts/schaufenster/screenshots.ts
```

`AUTH_SECRET` ist derselbe Platzhalter wie in `ci.yml`, kein echter Schlüssel. Das Skript

- startet einen eigenen Next-Dev-Server auf Port 3000 und den Fotoserver auf 3100. Der Server bekommt nur eine
  ausdrückliche Umgebung: Resend und Anthropic mit den Platzhaltern aus `playwright.config.ts`
  (`RESEND_API_KEY=e2e-no-mail`, `ANTHROPIC_API_KEY=e2e-no-ai`), `ALLOW_TEST_AUTH=true`, und alle übrigen
  Dienst-Variablen aus Code und `.env.example` (R2, Google, `AGENT_SECRET`, …) leer. Next lädt `.env` und
  `.env.local` aus dem Repo, füllt damit aber nur Variablen auf, die fehlen; die leeren gewinnen. Ein Variablenname,
  den weder der Code noch `.env.example` kennt, käme aus einer `.env` im Repo durch,
- bricht ab, wenn auf 3000 oder 3100 schon etwas läuft. Ein fremder Server mit echten Schlüsseln wird nie benutzt,
- meldet sich über `/api/auth/test-signin` als Mara Lindner bzw. Nora Marlowe an,
- nimmt je Sprache sechs Web-Ansichten (1440 × 900: Rezepte, Rezept, Kalender, Einkaufsliste, Kochbuch, Import) und drei
  Küchen-Display-Ansichten (1280 × 800: Auswahl, Übersicht, Kochen) auf,
- schreibt sie nach `docs/projekt/bilder/<web|kd>-<ansicht>-<de|en>.webp`.

Die Import-Ansicht zeigt eine abgefangene Vorschau (kein echter Abruf, keine KI). Die Rezept-Ansicht ist die
ganze Seite, die übrigen sind das Fenster.

Die Bilder sind WebP in Qualität 90: Als PNG waren die 24 Bilder zusammen 13,8 MB, als WebP 2,3 MB.

Es gibt nur helle Bilder: Die App kennt keinen Dunkelmodus (`DESIGN.md`).

Der erste Lauf braucht ein paar Minuten, weil der Dev-Server jede Seite beim ersten Aufruf übersetzt.

## iPhone-Bilder

Zwei Terminals.

Terminal 1, Produktions-Build und Fotoserver (der Build dauert ein bis zwei Minuten):

```bash
export DB="postgresql://postgres:postgres@localhost:5432/mise_test"
AUTH_SECRET=ci-dummy-secret-not-for-production DATABASE_URL="$DB" \
  npx tsx scripts/schaufenster/screenshots.ts --nur-server
```

Bis „Bereit: …“ erscheint, warten. Der Produktions-Build ist nötig, weil der Dev-Server ein Next-Symbol in die
Seite einblendet.

Terminal 2:

```bash
scripts/schaufenster/iphone.sh            # Standard: iPhone 17 Pro
scripts/schaufenster/iphone.sh "iPhone 18 Pro"
```

Das Skript bootet den Simulator, meldet Safari über die test-signin-URL an (deutsch über `localhost`, englisch über `127.0.0.1`: Safari hält Cookies je Host, so bleibt die Anmeldung der einen Familie von der anderen getrennt) und nimmt mit
`xcrun simctl io <gerät> screenshot` je Sprache Rezeptliste, Rezept und Einkaufsliste auf
(`docs/projekt/bilder/ios-<ansicht>-<de|en>.webp`, Umwandlung mit `webp.ts`).

Stolpersteine beim ersten Start des Simulators:

- Beim ersten Aufruf ist die Seite manchmal noch leer oder lädt noch. Das Skript erkennt das an der Dateigröße, wartet und nimmt bis zu viermal neu auf, sonst bricht es ab.
- `openurl` läuft in einen Timeout, solange der Simulator noch hochfährt. Das Skript versucht es bis zu 30 Mal.
- Beim allerersten Safari-Start erscheinen Startseite und ein Hinweis „Lesezeichen, Menü …“. Den Hinweis mit
  dem X wegtippen und das Skript neu starten, sonst ist er in der ersten Aufnahme.
- In der Adressleiste steht „localhost“. Das ist die Safari-Oberfläche und bleibt im Bild.

Die Koch-Ansicht (`/kd/…`) fehlt bei den iPhone-Bildern: Sie ist für das Küchen-Display gebaut und auf dem
Telefon winzig.

Danach beide Server mit Strg+C beenden und `xcrun simctl shutdown booted` ausführen.

## Bilder prüfen

Vor dem Einchecken jedes Bild ansehen, zum Beispiel als Kontaktbogen: keine Fehlerseite, keine leere Ansicht, kein Ladekreisel, die Sprache der Daten passt zur Sprache der Oberfläche, kein „E2E Tester“, keine Adresse
mit `@test.example`. Wer Rezepte oder Oberfläche geändert hat, läuft Seed und beide Screenshot-Skripte neu.

## Bekannte Unschärfen der englischen Bilder

Stand 06.12.2026, nach #280: Die Kategorien der Einkaufsliste erscheinen auf Englisch („Meat & Fish“). In den englischen
Bildern von Rezepten, Wochenplan, Einkaufsliste (Web und iPhone), Kochbuch und Küchen-Display blieb kein deutscher Rest.

Offen ist die Import-Seite: „Zurück“, „Link aus Zwischenablage einfügen“, „Zutaten“, „Schritte“, „Vorbereitung“,
„Kochen“ und „Übersetzen“ sind fest verdrahtet, und die Beispieladresse der Vorschau ist deutsch. Das Bild
`web-import-en.webp` steht deshalb nicht auf der Projektseite.
