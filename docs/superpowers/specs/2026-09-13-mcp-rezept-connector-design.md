# MCP-Rezept-Connector

## Ziel

Claude auf claude.ai kann Rezepte in mise-en-place anlegen, suchen, lesen,
ändern und löschen — über einen Custom Connector (Remote MCP, Streamable
HTTP), der als Route Handler in der bestehenden Next.js-App auf Railway
läuft.

Der typische Ablauf: man lässt sich im Gespräch ein Rezept entwickeln und
sagt „speicher das". Später „mach das nochmal, aber mit Hähnchen" — Claude
findet es wieder, ändert es, und das Ergebnis steht in der App und auf dem
Einkaufszettel.

---

## Entscheidungen und ihre Begründung

### Warum in der App und nicht auf dem Pi

Naheliegend wäre gewesen, es wie `home-mcp` und `sprachkurs-mcp` im
`heim-agent`-Repo zu machen: eigener Prozess auf `raspi-agent`, hinter
Tailscale Funnel. Dagegen sprechen hier zwei Dinge:

- Die Daten liegen in Railway-Postgres. Ein MCP-Server auf dem Pi müsste für
  jeden Tool-Call zurück nach Railway telefonieren — ein zusätzlicher Hop
  und ein zweites Deployment, das ausfallen kann, ohne dass irgendwas
  gewonnen wäre.
- Die App ist über `https://mise-en-place-production.up.railway.app` bereits
  öffentlich per HTTPS erreichbar, und claude.ai erreicht Custom Connectors
  ohnehin nur über Port 443. Der Funnel würde nur nachbauen, was schon da
  ist.

Als Route Handler hängt der Server direkt an Prisma, an `validators.ts` und
an der Nährwert-Schätzung, die per `after()` ohnehin schon läuft.

### Warum OAuth und nicht der geheime Pfad

`home-mcp` benutzt keinen Token, sondern eine Capability-URL: der geheime
Pfad `/{MCP_SECRET}/mcp` **ist** die Zugangskontrolle, abgesichert durch
localhost-Bind, Funnel und DNS-Rebinding-Schutz. Das trägt dort, weil die
Queue keine Nutzer kennt — es gibt genau einen Hausagenten.

Hier stimmt beides nicht. Die App ist ohnehin öffentlich, der geheime Pfad
wäre also die einzige Hürde und stünde im Klartext in der
Connector-Konfiguration. Vor allem aber hat mise-en-place ein echtes
Nutzer- und Familienmodell, das heute über `AGENT_FAMILY_EMAIL` — eine
hartkodierte Familie — umgangen wird.

Mit OAuth handelt der Connector als der Nutzer, der sich angemeldet hat:
Florians Claude sieht Florians Familie, Annas Claude ihre, und es liegt kein
geteiltes Secret herum. Für ein Werkzeug, das löschen kann, ist das der
richtige Zuschnitt.

**Der Agenten-Pfad bleibt unangetastet.** `requireAgentAuth()` und
`/api/agent/*` funktionieren weiter wie bisher — telefon-ai benutzt sie, und
dieser Entwurf ändert daran nichts.

### Auth hinter einer Funktion

Der OAuth-Flow bei claude.ai-Connectoren ist dokumentiert unzuverlässig:
Tokens, die nach Ablauf nie per Refresh erneuert werden
([claude-ai-mcp#247][i247]), Callbacks mit „Method Not Allowed"
([#313][i313]), Flows die nach erfolgreicher Anmeldung still stehenbleiben
([#291][i291]).

Deshalb steckt die Token-Prüfung in genau einer Funktion
(`src/lib/mcp-auth.ts`). Falls der Connector-Flow uns ärgert, ist ein
Rückfall auf den geheimen Pfad — den Ansatz, den `home-mcp` und
`sprachkurs-mcp` im Betrieb bewährt haben — eine kleine, lokale Änderung
statt eines Umbaus.

Gegen den Refresh-Bug aus #247 ausserdem: **Access-Token-Lebensdauer 30
Tage** statt der sonst üblichen Stunde. Refresh-Tokens gibt es trotzdem; die
lange Laufzeit ist nur die Versicherung dagegen, dass der Connector nach
einer Stunde stumm tot ist.

[i247]: https://github.com/anthropics/claude-ai-mcp/issues/247
[i313]: https://github.com/anthropics/claude-ai-mcp/issues/313
[i291]: https://github.com/anthropics/claude-ai-mcp/issues/291

---

## Werkzeuge

| Werkzeug | Zweck |
|---|---|
| `create_recipe` | Rezept anlegen, `source: "ai_generated"` |
| `search_recipes` | Suche über Titel, Beschreibung, **Zutaten** und Tags |
| `get_recipe` | Vollständiges Rezept inkl. Zutaten, Tags, Nährwerte |
| `list_recent_recipes` | Zuletzt geänderte Rezepte — damit „das von gestern" auffindbar ist |
| `update_recipe` | Teil-Update, Semantik wie `PUT /api/agent/recipes/[id]` |
| `delete_recipe` | Löschen, mit Kalender-Guard (siehe unten) |

Alle Werkzeuge sind auf die Familie des angemeldeten Nutzers begrenzt — wie
`requireAgentAuth()` es für den Telefon-Pfad tut.

### Ein- und Ausgaben

Eingaben werden mit den **bestehenden** Schemata aus `src/lib/validators.ts`
validiert (`createRecipeSchema`, `updateRecipeSchema`) — inklusive der
Einheiten-Aliasse (`tbsp` → `el`, `Stück` → `stueck`). Kein zweites
Schema-Set.

Fehler kommen als Klartext zurück, nicht als Zod-Dump: Claude soll dem
Nutzer sagen können, was fehlt. Vorbild ist der Ton in
`heim_agent/mcp_server.py` — „'xy' ist keine bekannte Einheit — nichts
angelegt. Möglich: …".

### Schritte: flach abgebildet

`Recipe.instructions` ist ein flaches `string[]` (Json-Spalte). Das Werkzeug
nimmt Schritte als einfache Strings entgegen. Strukturierte Schritte mit
Titel und Timer würden eine Migration plus Anpassung von Validatoren, allen
API-Routen und der Rezept-UI bedeuten — das ist ein eigenes Vorhaben, nicht
Teil dieses.

Reversibel: wenn strukturierte Schritte später kommen, ändert sich am
Werkzeug-Schema nur, dass es mehr annehmen darf.

### Doppelte

`create_recipe` prüft auf einen exakten Titeltreffer in derselben Familie.
Bei Treffer wird **nicht** stumm ein Zwilling angelegt, sondern das
bestehende Rezept mit seiner ID zurückgegeben und der Hinweis, dass es schon
existiert — Claude kann dann fragen, ob überschrieben (`update_recipe`) oder
trotzdem neu angelegt werden soll (`force: true`).

Grund: ein Retry oder ein zweites Gespräch über dasselbe Essen ist der
Normalfall, nicht die Ausnahme.

### Löschen mit Kalender-Guard

`prisma.recipe.delete` ist ein Hard-Delete, und am `Recipe` hängen vier
Cascades: `RecipeIngredient`, `RecipeTag`, `UserFavorite`, `RecipeNote` —
und `MealPlan`. Ein unbedachtes „lösch das mal" reisst also ein Loch in den
Wochenplan und damit in die daraus erzeugte Einkaufsliste.

Deshalb zweistufig:

1. `delete_recipe(id)` prüft auf `MealPlan`-Einträge ab heute. Gibt es
   welche, wird **nicht** gelöscht, sondern zurückgegeben, wann das Rezept
   eingeplant ist.
2. `delete_recipe(id, confirm: true)` löscht.

Kein Soft-Delete: ein `deletedAt` müsste in jeder Query der App
berücksichtigt werden — zu grosser Eingriff für den Gewinn.

### Suche

Die bestehende Suche (`GET /api/recipes?search=`) matcht nur `title` und
`description`. „Was kann ich mit Auberginen machen" fände damit nichts.

`search_recipes` sucht zusätzlich über Zutatennamen und Tags. Reine
Query-Erweiterung, keine Schema-Änderung.

---

## Schema

Drei neue Tabellen, rein additiv. **`Recipe` und alle bestehenden Modelle
bleiben unverändert.**

```prisma
model OAuthClient {
  id           String   @id @default(uuid())
  clientId     String   @unique
  clientSecret String?          // null bei public clients (PKCE)
  name         String
  redirectUris String[]
  createdAt    DateTime @default(now())

  authCodes OAuthAuthCode[]
  tokens    OAuthToken[]
}

model OAuthAuthCode {
  id                  String   @id @default(uuid())
  code                String   @unique
  codeChallenge       String
  codeChallengeMethod String   @default("S256")
  redirectUri         String
  scope               String
  expiresAt           DateTime
  usedAt              DateTime?

  clientId String
  client   OAuthClient @relation(fields: [clientId], references: [id], onDelete: Cascade)
  userId   String
  user     User        @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([clientId])
  @@index([userId])
}

model OAuthToken {
  id               String   @id @default(uuid())
  accessToken      String   @unique
  refreshToken     String?  @unique
  scope            String
  expiresAt        DateTime
  refreshExpiresAt DateTime?
  revokedAt        DateTime?
  createdAt        DateTime @default(now())

  clientId String
  client   OAuthClient @relation(fields: [clientId], references: [id], onDelete: Cascade)
  userId   String
  user     User        @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([clientId])
  @@index([userId])
}
```

`User` bekommt die beiden Gegen-Relationen (`oauthAuthCodes`,
`oauthTokens`) — sonst nichts.

Tokens werden gehasht gespeichert (SHA-256), nicht im Klartext; die Spalten
halten den Hash. Der Vergleich läuft timing-safe, wie schon in
`agent-auth.ts`.

---

## OAuth-Fluss

**Nachtrag aus der Umsetzung.** Die Annahme, das SDK bringe die
OAuth-Endpunkte mit, stimmt für Next.js nicht. In der aktuellen Fassung
(`@modelcontextprotocol/sdk` 1.30.0) sind `mcpAuthRouter`,
`requireBearerAuth` und `OAuthServerProvider` an Express gebunden —
`OAuthServerProvider.authorize()` bekommt ein `express.Response`. Route
Handler sind fetch-basiert, und Express soll nicht in die App gezogen
werden. Die fetch-nativen Auth-Helfer gehören zum 2.x-Umbau, der noch nicht
als `latest` veröffentlicht ist.

Vom SDK kommt deshalb der **Transport**
(`WebStandardStreamableHTTPServerTransport` — nimmt ein `Request`, gibt ein
`Response` zurück, passt genau auf einen Route Handler), der `McpServer`
samt Werkzeug-Registrierung, und die Wire-Typen aus `shared/auth.js`
(`OAuthMetadata`, `OAuthProtectedResourceMetadata`) für die Metadaten.

Selbst geschrieben sind die fünf Endpunkte: `/authorize` (als Seite, siehe
unten), `/api/oauth/token`, `/api/oauth/register` (Dynamic Client
Registration, RFC 7591), `/api/oauth/revoke` (RFC 7009) und die beiden
Metadata-Dokumente — `/.well-known/oauth-authorization-server` (RFC 8414)
und `/.well-known/oauth-protected-resource` (RFC 9728).

**Nachtrag: die CSP der App steht dem Zustimmungs-Formular im Weg.**
`next.config.ts` setzt `form-action 'self'`. Chrome prueft diese Direktive
aber nicht nur gegen das Ziel des Formulars, sondern auch gegen das Ziel der
**Weiterleitung danach** — und `/api/oauth/authorize` antwortet mit einem 303
zurueck zum OAuth-Client. Ergebnis: der Knopf „Zugriff erlauben" tut
scheinbar nichts, obwohl der Code serverseitig laengst erzeugt ist; die
Browser-Meldung nennt dabei irrefuehrend die urspruengliche Action-URL.

Die Zustimmungsseite bekommt deshalb eine eigene Header-Regel mit
`form-action 'self' https: http://localhost:*`. Sie muss **hinter** der
allgemeinen `/:path*`-Regel stehen: bei gleichem Header-Schluessel gewinnt in
Next.js die spaeter definierte. Die Lockerung gibt nichts preis — wohin
wirklich weitergeleitet wird, entscheidet der Endpunkt, und der laesst
ausschliesslich die beim Client hinterlegten `redirect_uris` zu.

Gefunden hat das kein Test, sondern der erste echte Verbindungsversuch: die
HTTP-Tests pruefen den 303 und finden ihn korrekt, die Regel greift erst im
Browser. Seitdem deckt `e2e/oauth-consent.spec.ts` den Klick ab.

**Zwei Dinge, die das Routing erzwingt.** Der App-Router liefert keine
Verzeichnisse mit führendem Punkt aus, die Metadaten müssen aber unter
`/.well-known/...` stehen — also Rewrites in `next.config.ts` auf normale
Routen. Und `src/proxy.ts` (die Middleware) beantwortet **jede** `/api/*`
ohne next-auth-Session mit 401; `/api/mcp` und die öffentlichen
OAuth-Endpunkte brauchen dort eine Ausnahme, weil sie ihre eigene
Authentifizierung mitbringen. `/api/oauth/authorize` bleibt bewusst hinter
dem Session-Gate.

Ablauf:

1. claude.ai liest `/.well-known/oauth-protected-resource`, findet den
   Authorization Server und registriert sich per DCR selbst.
2. `/oauth/authorize` ist eine **Seite**, kein API-Endpunkt. Damit greift
   das Auth-Gate in `src/proxy.ts` von selbst: wer nicht angemeldet ist,
   wird auf den bestehenden Login (E-Mail-Code) geschickt und kommt per
   `callbackUrl` zurück.
3. Zustimmungsseite: „Du bist als *Name* angemeldet. Claude Zugriff auf die
   Rezepte von Familie *X* geben?" mit den angefragten Scopes.
4. Authorization Code mit PKCE (S256) → `/token` → Access- und
   Refresh-Token.
5. `/api/mcp` prüft den Bearer-Token und löst ihn zu `{ userId, familyId }`
   auf — dieselbe Form, die `requireAgentAuth()` zurückgibt, damit die
   Handler nicht wissen müssen, woher die Identität kommt.

Scopes: `recipes.read` und `recipes.write`. Zwei statt einem, damit der
Zustimmungsdialog etwas Aussagekräftiges zeigt; `delete_recipe` und
`update_recipe` verlangen `recipes.write`.

---

## Gemeinsame Logik statt dritter Kopie

Die Rezept-Erzeugung steht heute **zweimal** fast identisch da: in
`src/app/api/recipes/route.ts` (POST, Session-Auth) und in
`src/app/api/agent/recipes/route.ts` (POST, Agenten-Auth) — Batch-Upsert der
Tags und Zutaten, `recipe.create`, `recipeIngredient.createMany`, dann die
Nährwerte per `after()`. Beim Update dasselbe Bild.

Die MCP-Werkzeuge wären die dritte Kopie. Stattdessen wandert die Logik nach
`src/lib/recipes.ts`:

```typescript
export async function createRecipe(input: CreateRecipeInput, actor: { userId: string; familyId: string })
export async function updateRecipe(id: string, patch: UpdateRecipeInput, actor: Actor)
export async function deleteRecipe(id: string, actor: Actor, opts: { confirm: boolean })
export async function searchRecipes(query: string, actor: Actor, opts: { limit?: number })
```

Alle drei Aufrufer — Browser-Route, Agenten-Route, MCP — rufen dieselben
Funktionen. Die Auto-Klassifikation der Komponenten, die es nur auf dem
Browser-Pfad gibt, bleibt dort als Option des Aufrufers.

**Das ist ein Refactor an laufendem Code.** Die bestehenden
Integrationstests (`__tests__/api/recipes.integration.test.ts`,
`agent-recipes-update.integration.test.ts`,
`recipe-partial-update.integration.test.ts`) sind das Sicherheitsnetz und
müssen unverändert grün bleiben.

---

## Dateien

**Neu**

| Pfad | Inhalt |
|---|---|
| `src/lib/recipes.ts` | Gemeinsame Rezept-Logik (s.o.) |
| `src/lib/mcp-auth.ts` | Token-Prüfung, die eine Stelle für den Auth-Rückfall |
| `src/lib/oauth/store.ts` | Clients, Codes, Tokens — Ausgabe, Prüfung, Widerruf |
| `src/lib/oauth/config.ts` | Issuer- und Ressourcen-URL hinter dem Railway-Proxy |
| `src/lib/mcp/tools.ts` | Die sechs Werkzeuge |
| `src/app/api/mcp/route.ts` | MCP-Handler, Streamable HTTP (stateless) |
| `src/app/api/oauth/**` | authorize / token / register / revoke / metadata |
| `src/app/[locale]/oauth/authorize/page.tsx` | Zustimmungsseite auf next-auth-Session |
| `prisma/migrations/…` | Die drei Tabellen |

**Geändert**

| Pfad | Änderung |
|---|---|
| `src/app/api/recipes/route.ts` | ruft `src/lib/recipes.ts` |
| `src/app/api/recipes/[id]/route.ts` | dito |
| `src/app/api/agent/recipes/route.ts` | dito |
| `src/app/api/agent/recipes/[id]/route.ts` | dito |
| `prisma/schema.prisma` | drei Modelle, zwei Relationen an `User` |
| `src/proxy.ts` | Ausnahmen für `/api/mcp` und die öffentlichen OAuth-Endpunkte |
| `next.config.ts` | Rewrites von `/.well-known/...` auf die Metadata-Routen |
| `messages/de.json`, `messages/en.json` | Texte der Zustimmungsseite |
| `.env.example` | `MCP_ISSUER_URL` |
| `README.md` | Abschnitt „MCP" mit Connector-URL und Beispiel |

---

## Tests

- **Unit** (`__tests__/lib/`): Werkzeug-Eingaben gegen die Validatoren,
  Fehlertexte, Doppelten-Erkennung, PKCE-Verifikation, Token-Hashing.
- **Integration** (`__tests__/api/`): jedes Werkzeug einmal gegen echtes
  Postgres — anlegen, suchen (auch über eine Zutat), lesen, ändern,
  löschen mit und ohne Kalender-Eintrag; Familien-Isolation (fremdes Rezept
  ist nicht sicht- und nicht löschbar); abgelaufener und widerrufener Token
  werden abgewiesen.
- Die bestehenden Rezept-Integrationstests bleiben unverändert und dienen
  als Regressionsnetz für den Refactor.

---

## Nicht in Scope

- Einkaufsliste und Wochenplan als MCP-Werkzeuge. Die Endpunkte gibt es
  (`/api/agent/shopping/*`), aber der Auftrag sind Rezepte.
- Strukturierte Schritte mit Titel und Timer (eigenes Vorhaben, s.o.).
- Soft-Delete.
- Bilder-Upload über MCP.
- Ablösung von `requireAgentAuth()` für telefon-ai.
