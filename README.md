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

Der Connector handelt **als der angemeldete Nutzer**: er sieht genau die
Rezepte von dessen Familie. Anders als der Agenten-Pfad (`/api/agent/*`, ein
geteiltes Secret auf eine fest eingestellte Familie) braucht er kein Secret
in der Konfiguration. Wer einen eigenen Zugang will, legt seinen eigenen
Connector an — es gibt nichts zu teilen.

### Inbetriebnahme

Nach jedem Schritt steht, woran man erkennt, dass er geklappt hat.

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

*Geprueft:* zurueck in claude.ai zeigt der Connector sechs Werkzeuge.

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

1. Nixpacks erkennt Next.js und baut
2. `prisma migrate deploy` laeuft vor `next start`
3. Umgebungsvariablen sind im Railway Dashboard konfiguriert
