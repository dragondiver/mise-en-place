> **Archiv, Stand 27.09.2026.** Die dauerhaft gültigen Lehren 1–4 stehen
> jetzt als Regeln in AGENTS.md („Prisma on Railway“). Verbleib der Punkte:
>
> | Punkt | Stand |
> |---|---|
> | Kurzfristig 1–3 (`requireAuth`, Image-Hosts, Fire-and-Forget) | erledigt; Image-Hosts mit #55 am 24.08. |
> | Mittelfristig 4, Rate-Limit in DB | **teilweise** — `ai/generate` hat noch eine In-Memory-Map, hier fälschlich als erledigt geführt: #107 |
> | Mittelfristig 5, Rezeptliste | Zutaten raus; Pagination offen: #108 |
> | Mittelfristig 6, Error-Tracking | offen, kein Issue (Idee) |
> | Langfristig 7–9 (Worker, Redis, Accelerate) | Ideen, kein Issue |

# Railway Architektur — Findings & Inspirationen

Erstellt nach DB-Review, Performance-Analyse und Blueprint-Recherche (Mai 2026).

---

## Was wir gelernt haben (die harte Tour)

### 1. PrismaPg ohne Pool = eine einzige DB-Verbindung

**Problem:** `new PrismaPg({ connectionString })` ohne expliziten `pg.Pool` erstellt intern `max: 1`.  
**Symptom:** P2028 Transaction-Timeout bei gleichzeitigen Requests.  
**Fix:** `new Pool({ max: 5 })` übergeben — Node.js Event Loop braucht viel weniger Connections als Java-Threads.

```typescript
const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 30_000 });
const adapter = new PrismaPg(pool);
```

> Java-Hintergrund: Multi-threaded Apps brauchen 1 Connection pro Thread. Node.js ist single-threaded — während ein Request auf DB wartet, bearbeitet der Event Loop schon den nächsten. 5 Connections reichen für ~50 gleichzeitige Requests.

### 2. Prisma `$transaction(async tx => { /* Schleife */ })` ist eine Falle

**Problem:** Jeder `await` innerhalb einer Transaktion ist ein sequentieller DB-Roundtrip über dieselbe Connection. 29 Ingredient-Upserts × ~500ms = Timeout.

**Warum ~500ms?** DeprecationWarning: `Calling client.query() when already executing` — der `pg`-Client queued Queries statt sie zu pipelinen.

**Regel:** Upserts (Lookup-Daten wie Tags, Ingredients) gehören **außerhalb** der Transaktion. In die Transaktion kommen nur atomare Writes.

```typescript
// ❌ Falsch
await prisma.$transaction(async tx => {
  for (const ing of ingredients) await tx.ingredient.upsert(...); // Timeout!
});

// ✅ Richtig
for (const ing of ingredients) await prisma.ingredient.upsert(...); // außerhalb
await prisma.recipe.create({ data: { ingredients: { create: records } } }); // atomic
```

### 3. `createMany` statt Schleife für Bulk-Inserts

Ein SQL-Statement statt N Roundtrips. Für Shopping-Items, Ingredients, Tags immer `createMany` bevorzugen wenn möglich.

### 4. `@@unique([recipeId, ingredientId])` war zu restriktiv

Echte Rezepte haben dieselbe Zutat mehrfach (z.B. "Salz" in Marinade und Teig). Unique Constraint entfernt, `@@index([recipeId])` statt.

---

## Identifizierte technische Schulden

### ✅ Behoben: Double DB-Hit bei jedem Request

> Stand 22.08.2026: `requireAuth()` in `src/lib/auth-helpers.ts` liest `familyId`, `role` und `locale` direkt aus der Session — kein DB-Zugriff mehr pro Request.

`requireAuth()` ruft `auth()` (JWT decode) auf und danach **nochmal** `prisma.user.findUnique()` — obwohl `familyId`, `role`, `locale` bereits im JWT stecken.

```typescript
// Aktuell: 1 DB-Query pro Request unnötig
// Fix: JWT-Daten direkt aus session.user lesen (kein DB-Roundtrip)
export async function requireAuth() {
  const session = await auth();
  if (!session?.user?.id) return null;
  return session.user; // familyId, role etc. sind bereits im JWT
}
```

**Auswirkung:** Jeder authentifizierte API-Request macht 1 unnötigen DB-Hit.

### ✅ Behoben: In-Memory Rate Limiting kaputt bei Restarts

> Stand 22.08.2026: Die `Map` ist weg. `checkRateLimit()` in `src/lib/rate-limit.ts` zählt über die Tabelle `rateLimitLog` und hält damit über Restarts und mehrere Instanzen. Im Einsatz in allen sieben KI-Routen.

`src/app/api/ai/scan/route.ts` nutzt eine `Map` im Modul-Scope für Rate Limiting.  
Bei jedem Railway-Restart (Deploy, Crash, Scaling) → Counter weg → Limit umgehbar.

**Fix-Optionen:**
- Kurzfristig: Rate-Limit in DB speichern (einfach, kein extra Service)
- Langfristig: Redis-Service auf Railway hinzufügen

### ✅ Behoben: Fire-and-Forget ohne Error Boundary

> Stand 22.08.2026: Alle Aufrufe von `generateItemsForList()` in `calendar/route.ts` und `shopping/route.ts` sind `await`ed.

`generateItemsForList()` in `calendar/route.ts` wird ohne `await` gestartet. Wenn es crasht: Shopping-Liste ist inkonsistent, keine Fehlermeldung, kein Log.

```typescript
// Aktuell
void (async () => { await generateItemsForList(...); })(); // ❌ Fehler verschwindet

// Besser
generateItemsForList(...).catch(err => console.error("[ShoppingList] Fehler:", err));
```

### ✅ Behoben: GET /api/recipes lädt alle Zutaten

> Stand 22.08.2026: Der `include`-Block in `recipes/route.ts` enthält nur noch `tags`, `favorites` und `createdBy` — keine `ingredients`.

`recipes/route.ts` lädt für die Listenansicht `ingredients: { include: { ingredient: true } }` — die Zutatenliste braucht die Rezeptliste nicht. Bei 100+ Rezepten wächst das linear.

```typescript
// Listenansicht: Zutaten weglassen
include: {
  tags: { include: { tag: true } },
  favorites: { where: { userId: user.id } },
  // ⛔ keine ingredients
}
```

### 🟡 Noch offen: Image-Proxy zu offen

> Stand 22.08.2026: **weiterhin offen.** Die spezifischen `r2.dev`-Patterns wurden ergänzt, aber das Catch-all `hostname: "**"` steht weiter in `next.config` (Zeile 11) und hebt sie damit auf.

`next.config.ts` erlaubt `hostname: "**"` für Next.js Image Optimization — jeder kann beliebige externe Images über eure Domain proxyen.

```typescript
// Fix: nur genutzte Hostnames erlauben
remotePatterns: [
  { protocol: "https", hostname: "*.r2.dev" },
  { protocol: "https", hostname: "pub-*.r2.dev" },
  { protocol: "https", hostname: "lh3.googleusercontent.com" }, // Google OAuth
],
```

### 🟢 Kein strukturiertes Logging / Error Tracking

Aktuell nur `console.error`. Wenn ein Fehler in Production auftritt: kein Stack-Trace-Kontext, keine Alerts.

**Empfehlung:** Sentry (kostenlos, Railway-kompatibel) oder Betterstack Log Drain.

---

## Blueprint-Erkenntnisse aus Railway Templates

Analyse von ~80 Railway-Blueprints ergab folgende Best Practices, die fast alle nutzen, wir noch nicht:

### railway.json mit Health Check (jetzt implementiert ✅)

```json
{
  "deploy": {
    "healthcheckPath": "/api/health",
    "healthcheckTimeout": 30,
    "restartPolicyType": "ON_FAILURE",
    "restartPolicyMaxRetries": 3
  }
}
```

Ohne Health Check weiß Railway nicht ob die App wirklich läuft — es prüft nur ob der Prozess lebt, nicht ob die DB erreichbar ist.

### Worker-Service für Heavy-Lifting

Interessante Pattern aus n8n Queue Mode Blueprint: **App-Service und Worker-Service trennen.**

Relevant für uns: `generateItemsForList()` (AI-Call + DB-Writes) läuft heute im Request-Kontext des App-Servers. Bei vielen gleichzeitigen Kalender-Updates blockiert das den App-Server.

**Mögliche Architektur:**
```
App-Service (Next.js)  →  Queue (DB-Tabelle oder Redis)  →  Worker-Service (Node.js)
     Request kommt an        Job wird eingereiht              Job läuft async
     Response sofort         keine Blockierung                Shopping-Liste wird aktuell
```

Railway macht es einfach, einen zweiten Service zu einem bestehenden Projekt hinzuzufügen.

### Interessante Blueprints zur weiteren Inspiration

| Blueprint | Kategorie | Warum interessant |
|-----------|-----------|-------------------|
| **Railway SaaS Starter** | Starters | Ähnlicher Stack (Next.js + Postgres + Auth) — Muster vergleichen |
| **Railway Job Engine** | Queues | Background-Job-Queue — für robuste async Verarbeitung |
| **Umami Analytics** | Analytics | Privacy-first Analytics — Alternative zu Google Analytics |
| **n8n Queue Mode** | Automation | Worker-Pattern — Inspiration für Shopping-Listen-Generierung |
| **Flowise** | AI/ML | AI-Pipeline-Patterns — für Rezept-Scanning Weiterentwicklung |
| **Boxcar (Payload CMS + R2)** | CMS | R2-Integration Pattern — ähnlich wie unsere Bild-Uploads |

---

## Architektur-Empfehlungen für die Zukunft

### Kurzfristig (< 1 Tag)

1. `requireAuth()` DB-Hit entfernen — JWT direkt nutzen
2. `hostname: "**"` in next.config.ts einschränken
3. Fire-and-Forget mit `.catch()` absichern

### Mittelfristig (1-2 Wochen)

4. Rate Limiting in DB verlagern (kein Redis nötig)
5. GET /api/recipes: Ingredients aus Listenansicht entfernen, Pagination hinzufügen
6. Sentry oder Betterstack einbinden

### Langfristig (wenn Traffic wächst)

7. Worker-Service für `generateItemsForList()` als separaten Railway-Service
8. Redis-Service für Rate Limiting und Job Queue
9. Prisma Accelerate evaluieren (Connection Pooling as a Service, Railway-kompatibel)

---

## Nützliche Railway-Links

- Templates durchsuchen: https://railway.com/templates
- Docs (LLM-optimiert): https://docs.railway.com/api/llms-docs.md
- Community: https://station.railway.com
- Prisma + Railway Guide: https://docs.railway.com/guides/prisma
