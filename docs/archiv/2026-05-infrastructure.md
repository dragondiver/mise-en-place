> **Archiv, Stand 27.09.2026.** Überholt: Railway baut seit 18.05.2026 mit
> dem `Dockerfile` (weder Nixpacks noch Railpack), Tests laufen gegen eine
> lokale bzw. CI-Postgres `mise_test` statt gegen die Railway-Test-DB, es gibt
> einen Healthcheck (`railway.json`, `/api/health`), und CI, Resend, Google
> und claude.ai als MCP-Client fehlen. Aktuell: README „Deployment“ und
> AGENTS.md.

# Infrastruktur

```mermaid
graph TB
    subgraph User["Nutzer"]
        Browser["Browser / PWA"]
        Mobile["iOS / Android\n(Add to Home Screen)"]
    end

    subgraph Railway["Railway (Production)"]
        App["mise-en-place\nNext.js 16\nnixpacks build\nmise-en-place-production.up.railway.app"]
        DB[("Postgres\nRailway Managed")]
    end

    subgraph Cloudflare["Cloudflare"]
        R2["R2 Bucket\nrezept-bilder\npub-xxx.r2.dev"]
    end

    subgraph Anthropic["Anthropic"]
        Claude["Claude Haiku\nAPI\nai.ts"]
    end

    subgraph GitHub["GitHub"]
        Repo["dragondiver/mise-en-place\nbranch: main"]
    end

    subgraph Local["Lokal (Dev)"]
        DevServer["Next.js Dev Server\nlocalhost:3000"]
        LocalDB["Railway Test DB\n(TEST_DATABASE_URL)"]
    end

    Browser --> App
    Mobile --> App
    App --> DB
    App --> R2
    App --> Claude
    Repo -->|"push → auto-deploy\nRAILPACK builder"| App
    DevServer --> DB
    DevServer --> R2
    DevServer --> Claude
    LocalDB -.->|Integration Tests| DevServer
```

## Deployment-Flow

`git push main` → Railway erkennt den Push via GitHub-Integration → RAILPACK baut das Image → Zero-downtime Deploy auf `mise-en-place-production.up.railway.app`

## Services

| Service | Anbieter | Zweck |
|---|---|---|
| Next.js App | Railway | Frontend + API |
| PostgreSQL | Railway Managed | Datenbank |
| R2 Bucket | Cloudflare | Bild-Speicher |
| Claude Haiku | Anthropic | KI-Extraktion, Scan, Vorschläge |
| GitHub | GitHub | Source Control + Deploy-Trigger |
