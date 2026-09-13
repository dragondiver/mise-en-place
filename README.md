# Mise en Place

Familienfreundliche Rezeptverwaltung mit KI-Funktionen. Plane deine Woche, generiere Einkaufslisten und lass dir Rezepte vorschlagen.

## Features

- **Rezeptverwaltung** -- Erstellen, bearbeiten, taggen, favorisieren
- **Rezept-Scan** -- Foto eines Rezepts hochladen, KI extrahiert Zutaten und Anleitung
- **KI-Vorschlaege** -- Rezepte generieren lassen basierend auf Kueche, Vorlieben und Vorrat
- **Wochenkalender** -- Mahlzeiten planen (Fruehstueck, Mittag, Abend, Snack)
- **Einkaufsliste** -- KI-aggregiert aus dem Kalender, intelligent zusammengefasst
- **Vorratsverwaltung** -- Pantry-Tracking, wird bei Einkaufsliste beruecksichtigt
- **Familien** -- Gemeinsame Rezepte, Kalender und Listen fuer die ganze Familie
- **Mehrsprachig** -- Deutsch und Englisch (next-intl)
- **Responsive** -- Mobile-first mit Desktop-Layout

## Tech Stack

| Schicht | Technologie |
|---------|-------------|
| Framework | Next.js 16 (App Router) |
| Sprache | TypeScript |
| Styling | Tailwind CSS |
| Datenbank | PostgreSQL (Prisma ORM) |
| Auth | NextAuth v5 (Credentials) |
| KI | Anthropic Claude Sonnet 4.5 |
| Bildspeicher | Cloudflare R2 (S3-kompatibel) |
| i18n | next-intl (de/en) |
| Validierung | Zod |
| Tests | Vitest |
| Hosting | Railway (Auto-Deploy von main) |

## Projektstruktur

```
src/
  app/
    [locale]/           # Seiten (Rezepte, Kalender, Einkaufen, Vorrat, Vorschlaege, Settings)
    api/                # API-Routen
      ai/               #   KI: generate, scan, suggest
      auth/             #   NextAuth + Registrierung
      calendar/         #   Mahlzeitenplanung
      family/           #   Familieneinstellungen
      recipes/          #   CRUD Rezepte
      agent/            #   KI-Telefon (Bearer-Token, AGENT_SECRET)
      mcp/              #   MCP-Server fuer den claude.ai-Connector
      oauth/            #   OAuth fuer den MCP-Connector
      shopping/         #   Einkaufslisten (AI-Aggregation)
      pantry/           #   Vorrat
      upload/           #   R2 Signed-URL Upload
      tags/             #   Tag-Verwaltung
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

- Node.js >= 18
- PostgreSQL-Datenbank
- Anthropic API Key
- Cloudflare R2 Bucket (fuer Bildupload)

### Umgebungsvariablen

```env
DATABASE_URL=postgresql://user:pass@host:5432/dbname
NEXTAUTH_SECRET=<random-secret>
NEXTAUTH_URL=http://localhost:3000
AUTH_TRUST_HOST=true
ANTHROPIC_API_KEY=sk-ant-...

# Cloudflare R2 (optional, fuer Bildupload)
R2_ACCOUNT_ID=...
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET_NAME=...
R2_PUBLIC_URL=https://pub-....r2.dev
```

### Installation

```bash
npm install
npx prisma migrate deploy
npx prisma db seed
npm run dev
```

### Tests

```bash
npm test              # Unit-Tests (Vitest)
npm run test:int      # Integration-Tests (braucht DB)
npx tsc --noEmit      # Type-Check
```

## MCP (claude.ai Custom Connector)

Claude kann Rezepte direkt in mise-en-place anlegen, suchen, lesen, aendern
und loeschen — ueber einen Custom Connector. Der MCP-Server laeuft als
Route Handler in dieser App (Streamable HTTP), es gibt also keinen zweiten
Dienst zu betreiben.

### Connector-URL

```
https://mise-en-place-production.up.railway.app/api/mcp
```

In claude.ai unter *Einstellungen -> Connectors -> Custom Connector
hinzufuegen* eintragen. Alles Weitere findet Claude selbst: es liest
`/.well-known/oauth-protected-resource`, registriert sich per Dynamic Client
Registration und schickt dich durch die Anmeldung. Du landest auf einer
Zustimmungsseite dieser App ("Claude mit deinen Rezepten verbinden?") — wenn
du dort nicht angemeldet bist, kommt vorher der normale Login per
E-Mail-Code.

Der Connector handelt danach **als du**: er sieht genau die Rezepte deiner
Familie. Anders als der Agenten-Pfad (`/api/agent/*`, ein geteiltes Secret
auf eine fest eingestellte Familie) braucht er kein Secret in der
Konfiguration.

### Werkzeuge

| Werkzeug | Was es tut |
|---|---|
| `create_recipe` | Rezept anlegen (`source: ai_generated`) |
| `search_recipes` | Suche ueber Titel, Beschreibung, **Zutaten** und Tags |
| `list_recent_recipes` | Zuletzt geaenderte Rezepte |
| `get_recipe` | Rezept vollstaendig lesen |
| `update_recipe` | Teil-Update; nur mitgeschickte Felder aendern sich |
| `delete_recipe` | Loeschen, mit Kalender-Guard (s.u.) |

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

### Konfiguration

```bash
MCP_ISSUER_URL="https://mise-en-place-production.up.railway.app"
```

Oeffentlich erreichbare URL dieser App. Wird sie nicht gesetzt, faellt der
Server auf `NEXTAUTH_URL` und dann auf die Forwarded-Header zurueck — auf
Railway ist das Raten aber unnoetig, also lieber eintragen.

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

1. Nixpacks erkennt Next.js und baut
2. `prisma migrate deploy` laeuft vor `next start`
3. Umgebungsvariablen sind im Railway Dashboard konfiguriert
