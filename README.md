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

## Deployment

Railway deployed automatisch bei `git push origin main`:

1. Nixpacks erkennt Next.js und baut
2. `prisma migrate deploy` laeuft vor `next start`
3. Umgebungsvariablen sind im Railway Dashboard konfiguriert
