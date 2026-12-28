# Mise en Place

[English version](README.md)

Projektseite (Deutsch und Englisch): <https://dragondiver.github.io/mise-en-place/projekt/>

Beiträge zum Projekt im Blog: <https://fhuber.com/#p-mise-en-place> (Deutsch), <https://fhuber.com/en/#p-mise-en-place> (English).

Familienfreundliche Rezeptverwaltung mit KI-Funktionen. Plane deine Woche, generiere Einkaufslisten und lass dir Rezepte vorschlagen.

Issues und Pull Requests sind auf Deutsch und auf Englisch willkommen.

## Features

- **Rezeptverwaltung** -- Erstellen, bearbeiten, taggen, favorisieren
- **Rezept-Scan** -- Foto eines Rezepts hochladen, KI extrahiert Zutaten und Anleitung
- **Rezept-Import** -- aus URL (JSON-LD, sonst Jina Reader + KI), PDF mit Bildern, Freitext, Uebersetzung
- **KI-Rezepte** -- Rezepte generieren lassen nach Kueche und Vorlieben
- **Naehrwerte** -- Kalorien pro Portion werden per KI geschaetzt
- **Notizen und Bewertung** -- eigene Notizen und Sterne pro Rezept
- **Wochenkalender** -- Mahlzeiten planen (Fruehstueck, Mittag, Abend, Snack), mehrere Rezepte pro Mahlzeit
- **Einkaufsliste** -- aus dem Kalender gebaut. Die KI ordnet jeden Zutatennamen aus den Rezepten einmal einem Einkaufsnamen zu. Die Zuordnung wird je Familie gespeichert und lässt sich in den Einstellungen korrigieren. Gerechnet wird im Code. Abgehaktes verschwindet aus der Liste und lässt sich wieder einblenden. Es kommt nicht zurück, solange das Rezept noch bevorsteht. Braucht der Plan mehr, steht nur die fehlende Menge auf der Liste. Einkaufszettel per Foto.
- **Familien** -- Gemeinsame Rezepte, Kalender und Listen fuer die ganze Familie
- **Nur mit Einladung** -- Anmeldung per E-Mail-Code oder Google, Admin-Bereich fuer Einladungen und Nutzer
- **Claude-Anbindung** -- MCP-Connector fuer claude.ai (mit OAuth) und Agent-API fuer das KI-Telefon
- **Mehrsprachig** -- Deutsch und Englisch (next-intl)
- **Responsive** -- Mobile-first mit Desktop-Layout

## Tech Stack

| Schicht | Technologie |
|---------|-------------|
| Framework | Next.js 16 (App Router) |
| Sprache | TypeScript |
| Styling | Tailwind CSS |
| Datenbank | PostgreSQL (Prisma ORM) |
| Auth | NextAuth v5: E-Mail-Code (Resend) und Google |
| KI | Anthropic Claude — Sonnet, Opus und Haiku je nach Aufgabe (`src/lib/ai.ts`) |
| Bildspeicher | Cloudflare R2 (S3-kompatibel) |
| i18n | next-intl (de/en) |
| Validierung | Zod |
| Tests | Vitest (Unit, Integration), Playwright (E2E) |
| Hosting | Railway (Dockerfile, Auto-Deploy von main nach gruener CI) |

## Projektstruktur

```
src/
  app/
    [locale]/           # Seiten (Rezepte, Kalender, Einkaufen, Vorschlaege, Settings, Admin, Login)
    api/                # API-Routen
      admin/            #   Einladungen und Nutzer (nur ADMIN_EMAILS)
      agent/            #   KI-Telefon (Bearer-Token, AGENT_SECRET)
      ai/               #   KI: generate, scan; suggest ist eine reine DB-Abfrage
      auth/             #   NextAuth, E-Mail-Code, Test-Anmeldung (nur mise_test)
      calendar/         #   Mahlzeitenplanung
      family/           #   Familie und Einladungen
      health/           #   Healthcheck fuer Railway
      mcp/              #   MCP-Server fuer den claude.ai-Connector
      oauth/            #   OAuth fuer den MCP-Connector
      recipes/          #   Rezepte: CRUD, Import (URL, PDF, Text, Uebersetzung), Notizen
      shopping/         #   Einkaufslisten (AI-Aggregation, Zettel-Scan)
      upload/           #   R2 Signed-URL Upload
      categories/, tags/, share/, user/
  components/           # React-Komponenten
  lib/                  # Shared: AI, Auth, Prisma, Shopping-Logik, Validierung
  i18n/                 # next-intl Konfiguration
messages/               # de.json, en.json
prisma/
  schema.prisma         # Datenbankschema
  migrations/           # SQL-Migrationen
```

## Setup

### Voraussetzungen

- Node.js 26 (wie Dockerfile und CI)
- PostgreSQL-Datenbank
- Anthropic API Key
- Cloudflare R2 Bucket (fuer Bildupload)

### Umgebungsvariablen

Vorlage mit Erklaerungen: `.env.example`. Neben Datenbank, `AUTH_SECRET` und
`ANTHROPIC_API_KEY` braucht die volle App R2 (Bilder), `RESEND_API_KEY` und
`EMAIL_FROM` (Anmeldecodes, Einladungen), `GOOGLE_CLIENT_ID/SECRET`,
`ADMIN_EMAILS`, `AGENT_SECRET`/`AGENT_FAMILY_EMAIL` (KI-Telefon) und
`MCP_ISSUER_URL` (Connector, siehe unten).

### Installation

```bash
npm install
npx prisma migrate deploy
npx prisma db seed
npm run dev
```

### Tests

Wie welche Suite laeuft, mit lokaler Wegwerf-Datenbank: **AGENTS.md**,
Abschnitt „Testing Workflow“. Kurzform:

```bash
npm run typecheck && npm run lint
npm run test:regression   # Unit, Integration, E2E — vor jedem Push
```

## MCP (claude.ai Custom Connector)

Claude kann Rezepte direkt in mise-en-place anlegen, suchen, lesen, aendern
und loeschen — ueber einen Custom Connector. Der MCP-Server laeuft als
Route Handler in dieser App (Streamable HTTP), es gibt also keinen zweiten
Dienst zu betreiben.

Der Connector handelt **als der angemeldete Nutzer**: er sieht genau die
Rezepte von dessen Familie. Anders als der Agenten-Pfad (`/api/agent/*`, ein
geteiltes Secret auf eine fest eingestellte Familie) braucht er kein Secret
in der Konfiguration. Wer einen eigenen Zugang will, legt seinen eigenen
Connector an — es gibt nichts zu teilen.

### Inbetriebnahme

Nach jedem Schritt steht, woran man erkennt, dass er geklappt hat.

Die Befehle und URLs unten benutzen die Domain der eigenen Installation des Autors. Setze deine eigene Domain ein.

**1. `MCP_ISSUER_URL` in Railway setzen**

Dashboard -> Service -> *Variables*:

```bash
MCP_ISSUER_URL="https://mise-en-place-production.up.railway.app"
```

Ohne abschliessenden Schraegstrich. Die Metadaten muessen absolute URLs
nennen, und claude.ai vergleicht den `issuer` mit der Adresse, an die es die
Anfrage geschickt hat — auf Railway lauscht die App intern auf
`localhost:8080`, `request.url` zeigt dort also ins Leere. Ohne die Variable
faellt der Server auf `NEXTAUTH_URL` und dann auf die Forwarded-Header
zurueck; das Raten ist aber unnoetig.

**2. Deployen**

Ein Push nach `main` genuegt. Die drei OAuth-Tabellen legt die Migration
beim Start an — das Start-Kommando ist `prisma migrate deploy && next start`.

*Geprueft:* im Deploy-Log taucht `add_oauth_for_mcp_connector` auf, danach
wird der Healthcheck auf `/api/health` gruen.

**3. Die Endpunkte von aussen pruefen**

Diese drei Aufrufe vor dem Gang zu claude.ai. Sie trennen spaeter sauber, ob
ein Problem hier oder dort liegt:

```bash
HOST=https://mise-en-place-production.up.railway.app

curl -s $HOST/.well-known/oauth-protected-resource | jq
curl -s $HOST/.well-known/oauth-authorization-server | jq
curl -s -i -X POST $HOST/api/mcp -H 'Content-Type: application/json' -d '{}' | head -3
```

*Geprueft:* der erste liefert `"resource": "https://.../api/mcp"`, der
zweite einen `issuer`, der der `MCP_ISSUER_URL` entspricht (steht dort
`localhost`, ist Schritt 1 nicht angekommen), der dritte ein `401` mit einem
`www-authenticate`-Header. Kommt HTML statt JSON, greifen die Rewrites
nicht — dann stimmt etwas am Deploy nicht, nicht an claude.ai.

**4. Connector in claude.ai anlegen**

*Einstellungen -> Connectors -> Custom Connector hinzufuegen*, als URL:

```
https://mise-en-place-production.up.railway.app/api/mcp
```

Der Dialog erkennt den Rest selbst und markiert ihn mit "Detected" — das
ist zugleich die Bestaetigung, dass Schritt 3 wirklich durchlief:

| Feld | Auswahl | Warum |
|---|---|---|
| Authentication | **Sign in now** | Ohne Token gibt der Server nichts heraus; es gibt kein Werkzeug fuer Unangemeldete |
| OAuth client | **Register automatically (DCR)** | `/api/oauth/register` ist implementiert, eine client_id muss niemand eintragen |
| Request headers | leer | Die Authentifizierung laeuft vollstaendig ueber OAuth |

**5. Zugriff erteilen**

Claude schickt den Nutzer auf eine Seite *dieser* App: "Claude mit deinen
Rezepten verbinden?", darunter Name und die beiden angefragten Rechte. Wer
nicht angemeldet ist, kommt vorher durch den normalen Login per
E-Mail-Code.

*Geprueft:* zurueck in claude.ai zeigt der Connector acht Werkzeuge.

**6. Einmal wirklich benutzen**

"Was fuer Rezepte hab ich gespeichert?" -> es kommen echte Titel. Dann ein
Rezept entwickeln lassen, "speicher das" sagen — und **in der App
nachsehen**. Erst wenn es dort steht, ist der Weg wirklich durch.

Jedes Neu-Anlegen des Connectors erzeugt uebrigens eine weitere
`OAuthClient`-Zeile; alte bleiben stehen. In dieser Groessenordnung
harmlos, erklaert aber die Zeilen nach einer Fehlersuche.

### Werkzeuge

| Werkzeug | Was es tut |
|---|---|
| `create_recipe` | Rezept anlegen (`source: ai_generated`) |
| `search_recipes` | Suche ueber Titel, Beschreibung, **Zutaten** und Tags |
| `list_recent_recipes` | Zuletzt geaenderte Rezepte |
| `get_recipe` | Rezept vollstaendig lesen |
| `update_recipe` | Teil-Update; nur mitgeschickte Felder aendern sich |
| `delete_recipe` | Loeschen, mit Kalender-Guard (s.u.) |
| `add_shopping_items` | Artikel auf die neueste Einkaufsliste setzen (fuehrt gleiche Zutat + Einheit zusammen) |
| `get_shopping_list` | Einkaufsliste lesen, nach Warengruppe |

### Beispiel

> **Du:** Ich hab zwei Auberginen und keine Idee. Was Asiatisches?
>
> **Claude:** *(schlaegt ein Rezept vor)*
>
> **Du:** Perfekt, speicher das.
>
> **Claude:** *(ruft `create_recipe` auf)* Gespeichert als „Asiatische
> Aubergine mit Knoblauch-Sojasosse" — es steht jetzt in mise-en-place.
>
> **Du:** Mach nochmal dasselbe, aber fuer vier Leute.
>
> **Claude:** *(ruft `update_recipe` mit `servings: 4` auf)*

### Loeschen fragt nach

Am Rezept haengen fuenf Cascades, darunter der Wochenplan. Steht ein Rezept
noch im Kalender, loescht `delete_recipe` es **nicht**, sondern meldet die
Termine zurueck — Claude fragt dann nach und ruft erneut mit `confirm: true`
auf. Einen Papierkorb gibt es nicht.

### Rechte

Zwei Scopes: `recipes.read` und `recipes.write`. Die Zustimmungsseite zeigt,
was angefragt wird; ein Nur-Lese-Zugang kann suchen und lesen, aber nichts
aendern.

### Wenn der Connector zickt

Der Anlege-Flow bei claude.ai ist bekanntermassen launisch. Hilfreich in
dieser Reihenfolge:

1. `curl https://<host>/.well-known/oauth-protected-resource` — kommt das
   JSON-Dokument zurueck? Wenn nicht, stimmt `MCP_ISSUER_URL` nicht oder ein
   Proxy verschluckt den Pfad.
2. Connector loeschen und neu anlegen. „No tools available" trotz
   funktionierender URL ist meist das
   ([claude-ai-mcp#552](https://github.com/anthropics/claude-ai-mcp/issues/552)).
3. Access-Tokens gelten bewusst 30 Tage statt einer Stunde — es ist
   dokumentiert, dass claude.ai den Refresh-Grant nicht zuverlaessig benutzt
   und ein Connector nach Ablauf stumm unbrauchbar wird
   ([#247](https://github.com/anthropics/claude-ai-mcp/issues/247)).

## Deployment

Railway deployed automatisch bei `git push origin main`:

1. Railway wartet auf die GitHub-Checks (CI gruen), dann baut es mit dem
   `Dockerfile` im Root
2. `npm start` fuehrt `prisma migrate deploy` vor `next start` aus
3. Healthcheck `/api/health`, Restart-Policy und Build-Einstellungen stehen in
   `.railway/railway.ts` (Infrastructure as Code, Ablauf in
   [docs/railway-iac.md](docs/railway-iac.md)); Umgebungsvariablen im Railway-Dashboard

## Lizenz

MIT, siehe [LICENSE](LICENSE). Ausnahmen mit eigener Lizenz:

- Die Schriften DM Sans, Tenor Sans und Hanken Grotesk (`src/fonts/`, Kopien der ersten beiden in `docs/projekt/schriften/`) stehen unter der SIL Open Font License 1.1. Die Lizenztexte liegen daneben (`*-OFL.txt`).

Die Rezeptfotos in `scripts/schaufenster/bilder/` wurden mit der OpenAI-Bild-API erzeugt (`docs/schaufenster.md`).
