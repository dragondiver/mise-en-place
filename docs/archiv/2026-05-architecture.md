> **Archiv, Stand 27.09.2026.** Beschreibt die App vom Mai 2026 und ist an
> mehreren Stellen falsch: kein PATCH auf `/api/recipes/[id]`, `ai/suggest`
> ruft keine KI, Modelle sind Sonnet/Opus/Haiku statt nur Haiku. MCP-Connector,
> OAuth, Agent-API, Einladungen/Admin, E-Mail-Code-Login, Nährwerte und die
> neuen Import-Wege fehlen ganz. Aktueller Überblick: README, „Projektstruktur“.

# Architektur

```mermaid
graph TB
    subgraph Browser["Browser (Next.js Client)"]
        P1["/ — Rezeptliste + FAB"]
        P2["/recipes/[id] — Rezeptdetail"]
        P3["/recipes/new|edit — Formular"]
        P4["/recipes/import — URL/PDF Import"]
        P5["/recipes/scan — Kamera-Scan"]
        P6["/shopping — Einkaufsliste"]
        P7["/calendar — Mahlzeitenplan"]
        P8["/suggestions — KI-Vorschläge"]
        P9["/settings — Profil/Familie"]
    end

    subgraph API["API Routes (Next.js Server)"]
        subgraph Auth["Auth"]
            A1["NextAuth [...nextauth]"]
            A2["test-signin / test-cleanup"]
        end
        subgraph Recipes["Rezepte"]
            R1["GET/POST /api/recipes"]
            R2["GET/PATCH/DELETE /api/recipes/[id]"]
            R3["POST /api/recipes/[id]/favorite"]
            R4["POST /api/recipes/import/preview"]
            R5["POST /api/recipes/import/pdf"]
        end
        subgraph AI_API["KI"]
            AI1["POST /api/ai/generate"]
            AI2["POST /api/ai/scan"]
            AI3["POST /api/ai/suggest"]
        end
        subgraph Other["Sonstiges"]
            O1["POST /api/upload"]
            O2["GET /api/share"]
            O3["/api/shopping, /api/calendar"]
            O4["/api/family/*"]
        end
    end

    subgraph Lib["Bibliotheken (src/lib)"]
        L1["ai.ts — Anthropic Claude Haiku"]
        L2["recipe-scraper.ts — JSON-LD + AI-Fallback"]
        L3["r2.ts — Cloudflare R2"]
        L4["validators.ts — Zod Schemas"]
        L5["auth-helpers.ts — Session/Familie"]
        L6["shopping.ts — Einkaufslisten-Logik"]
    end

    subgraph External["Externe Dienste"]
        E1[("PostgreSQL\nRailway")]
        E2["Anthropic API\nClaude Haiku"]
        E3["Cloudflare R2\nBild-Speicher"]
        E4["Externe Websites\nJSON-LD Scraping"]
    end

    Browser --> API
    R4 --> L2
    R5 --> L1
    AI1 --> L1
    AI2 --> L1
    AI3 --> L1
    O1 --> L3
    API --> L4
    API --> L5
    O3 --> L6

    L1 --> E2
    L2 --> E4
    L2 -.->|Fallback| L1
    L3 --> E3
    L5 --> E1
```

## Kernflüsse

- **URL-Import**: Browser → `/api/recipes/import/preview` → `recipe-scraper.ts` → JSON-LD parsen → bei Misserfolg KI-Fallback via `ai.ts`
- **PDF-Import**: Browser → `/api/recipes/import/pdf` → `unpdf` Text-Extraktion → `ai.ts`
- **Kamera-Scan**: Browser → `/api/ai/scan` → `ai.ts` (Bild → Rezept)
- **Einkaufsliste**: Browser → `/api/shopping` → `shopping.ts` → DB; KI-Generierung via `/api/ai/generate`
- **Bilder**: Upload → `/api/upload` → `r2.ts` → Cloudflare R2 (URL wird in Recipe gespeichert)
- **Familie**: Einladungssystem mit Pending/Accept/Reject über `/api/family/invite/*`
