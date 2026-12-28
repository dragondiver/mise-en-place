<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Testing Workflow for Agents

Before you call a feature complete, run the full regression suite:

```bash
npm run test:regression
```

This runs in order:
1. **Unit tests** (`npm run test`) — validators, helpers, components. No DB needed.
2. **Integration tests** (`npm run test:integration`) — API route handlers against a real Postgres. Requires `TEST_DATABASE_URL` in `.env.test.local`, or any throwaway database (see below).
3. **E2E tests** (`npm run test:e2e`) — full browser flows via Playwright. Requires a running Next.js dev server (started automatically) and `ALLOW_TEST_AUTH=true` (set automatically in `playwright.config.ts`).

### When to run which suite

| Changed | Run |
|---|---|
| Pure logic (validators, helpers) | `npm run test` |
| API route handler | `npm run test:integration` |
| UI component or page | `npm run test:e2e` |
| Anything before push | `npm run test:regression` |

### Running against a local database

The suite does not depend on any data that has grown in the Railway test DB — every test seeds what it needs. So any empty Postgres works, and it is both faster and safer than the shared remote one. `docker-compose.yml` provides one that mirrors the CI service container exactly (same image, user, password and database name):

```bash
docker compose up -d db
export DB="postgresql://postgres:postgres@localhost:5432/mise_test"
DATABASE_URL="$DB" npx prisma migrate deploy
DATABASE_URL="$DB" TEST_DATABASE_URL="$DB" npm run test:integration
AUTH_SECRET=ci-dummy-secret-not-for-production \
  DATABASE_URL="$DB" TEST_DATABASE_URL="$DB" npm run test:e2e   # or: npm run test:regression
```

E2E additionally needs `AUTH_SECRET`, which normally comes from `.env` — a fresh worktree has none. Without it the dev server cannot issue the test sign-in cookie, and the suite ends in `page.waitForURL` timeouts whose cause (`AUTH_SECRET not set`) shows up only in the WebServer log. The value is the same dummy as in `ci.yml` and must never be a real secret. `NEXTAUTH_SECRET` is only read as a fallback and is not needed.

Local E2E runs also need the Chromium browser, installed once with `npx playwright install chromium` and again after every Playwright update. If it is missing, the run fails at once with "Executable doesn't exist".

Both database variables are required. `__tests__/helpers/setup-env.ts` copies `TEST_DATABASE_URL` over `DATABASE_URL`, so setting only the latter silently falls back to whatever `.env.test.local` points at. Putting both lines into `.env.test.local` (gitignored) saves the exports. The integration setup also checks the database name: if the target is not `mise_test` (for example because `TEST_DATABASE_URL` is missing and `.env` points at a real database), the run aborts with a clear message before any test writes. `docker compose down` stops the container and keeps the data; `down -v` throws it away.

Parallel local runs: `?schema=` in the URL does not separate them, because `src/lib/prisma.ts` builds the pg pool without a schema option and everything lands in `public`. Give each parallel run its own database. Give each run its own `E2E_PORT` (default 3000, e.g. `E2E_PORT=3300`) and its own throwaway Postgres on its own port. Before the run, check with `docker ps` that your container is really up: if `docker run` failed on a taken port binding, `DATABASE_URL` points at another worktree's database. After an aborted run, kill the orphaned `next-server` that still holds the port (`pkill playwright` does not end it).

### Continuous Integration

`.github/workflows/ci.yml` runs lint, typecheck, unit, integration and E2E on every push to `main` and every pull request. Integration and E2E get an ephemeral `postgres:16` service container, migrated with `prisma migrate deploy`.

CI needs **no repository secrets** — all external services are mocked in unit and integration tests. In E2E, `page.route()` intercepts only requests from the browser, not the server's own `fetch` to external services such as Anthropic or Resend; those fail and are handled as best effort. Keep it that way: a test that requires a real API key cannot run on Dependabot pull requests, which GitHub deliberately denies access to secrets.

E2E never sends real mail or makes billed AI calls: `playwright.config.ts` sets `RESEND_API_KEY` to the placeholder `e2e-no-mail` and `ANTHROPIC_API_KEY` to `e2e-no-ai` in `webServer.env`. It also sets `ANTHROPIC_BASE_URL` to `http://127.0.0.1:9`, which wins over a value exported in the shell. Resend is still called and answers 401. AI calls never leave the machine: `fetch` refuses that port, and the SDK gives up after its two retries (about 1.3 s per call). The server treats mail and AI enrichment (nutrition estimate, ingredient normalisation) as best effort. R2 needs no placeholder: the only server-side upload (`/api/recipes/import/pdf`) is intercepted with `page.route()` in every spec, and `/api/upload` only signs a URL. A new spec that lets a PDF import reach the server would change that. The limit: with `reuseExistingServer`, Playwright locally reuses a server already listening on the E2E port (3000 by default) and never applies these overrides — a `npm run dev` you started yourself keeps your real keys and base URL, sends mail to `@test.example` addresses and bills AI calls. Stop your own dev server before running E2E.

In CI, `playwright.config.ts` serves the production build (`npm start`) rather than `next dev`, because dev-mode per-route compilation turns into flaky timeouts.

`main` is protected by a repository ruleset: changes go through a pull request, all five checks must pass, and force-pushes and deletion are refused — for the repository owner too. Dependabot pull requests for patch and minor bumps enable auto-merge and land on their own once green; major bumps wait for a human. `.githooks/pre-push` additionally refuses a direct push locally and scans outgoing commits with gitleaks, which catches a secret before it ever reaches the history; activate it once per clone with `git config core.hooksPath .githooks`.

### Cloud sessions (claude.ai/code)

The SessionStart hook (`scripts/cloud-session-start.sh`) starts Postgres, installs dependencies, migrates `mise_test` and fetches Chromium. Setup and limits: `docs/cloud-umgebung.md`.

- Run `test:e2e` in the background; it can outlast the foreground limit of 10 minutes.
- `gh pr` and `gh issue` use GraphQL and get a 403 there. Use `gh api` (REST) or the built-in GitHub tools.
- Stop at a pull request with green CI. Never merge from a cloud session: a merge to `main` deploys to production and runs migrations.
- Never point `DATABASE_URL` at anything but `mise_test` on localhost.
- The `impeccable` script under Design Context exists only on Florian's Mac. Read PRODUCT.md, DESIGN.md and DESIGN.json directly instead.

### Adding tests for a new feature

**New API route** → add an integration test in `__tests__/api/<route>.integration.test.ts`. Follow the pattern in `recipes.integration.test.ts`: mock only `auth-helpers`, use real Prisma against the local `mise_test` database (see above), seed with `seedTestFamily()`, clean up with `cleanupTestFamily()`.

**New page or UI flow** → add an E2E spec in `e2e/<feature>.spec.ts`. Use the `authedPage` fixture from `e2e/fixtures.ts` for authenticated flows. Create test data via `page.request.post(...)` at the API level — don't drive data creation through the UI unless that IS the thing being tested.

### E2E test auth

The `/api/auth/test-signin?email=<email>` route is the E2E auth bypass. It:
1. Creates a user + family in the DB if they don't exist
2. Issues a valid NextAuth JWT cookie
3. Redirects to `/de`

It only works when **both** hold (`src/lib/test-auth.ts`, shared by `test-signin` and `test-cleanup`):
1. `ALLOW_TEST_AUTH=true`
2. `DATABASE_URL` names the database `mise_test` — the one from `docker-compose.yml` and the CI service container. The check is on the database name (URL path segment), not on a substring anywhere in the URL.

Otherwise both routes answer 403. This means E2E does **not** run against the Railway test DB (database `railway`) any more — use the local throwaway Postgres from the section above. `NODE_ENV` is deliberately not part of the check because CI runs E2E against the production build. Never set `ALLOW_TEST_AUTH` in production.

### E2E cleanup

The `/api/auth/test-cleanup?email=<email>` route (DELETE) removes the test user and all their data. The `authedPage` fixture in `e2e/fixtures.ts` calls this automatically in teardown.

If a run is aborted before teardown, leftover users (`e2e-worker-*`, `e2e-remove-target-*`, `*@test.example`) stay in the DB. Clean them out with:

```bash
# Dry-run against prod (Railway)
railway run --service Postgres sh -c \
  'DATABASE_URL="$DATABASE_PUBLIC_URL" npx tsx scripts/cleanup-e2e-users.ts'
# Add --apply to actually delete
```

## Prisma on Railway — rules learned the hard way

Kept from `docs/archiv/2026-08-railway-architecture-findings.md`, still true in the code:

- `PrismaPg` needs an explicit `pg.Pool` (`max: 5`, `src/lib/prisma.ts`); without it the adapter opens a single connection and concurrent requests time out (P2028).
- No upserts in a loop inside `$transaction`: every `await` is a sequential round trip on one connection. Batch-upsert lookup data (tags, ingredients) *before* the transaction; only atomic writes go inside.
- Use `createMany` for child rows instead of one `create` per row.
- `RecipeIngredient` has no unique constraint on (recipe, ingredient) on purpose — the same ingredient may appear twice in a recipe.

## Design Context

- **PRODUCT.md** — Strategie: Zielgruppe, Zweck, Markenpersönlichkeit, 5 Design-Prinzipien. Register: `product`.
- **DESIGN.md** — Visuell: Farb-System (OKLCH, Provence-Palette), Typografie (System UI), Spacing, Komponenten, Motion.
- **DESIGN.json** — Maschinenlesbare Tokens (Farben, Radien, Schatten, Motion-Kurven).

North Star: *"Ein gut geführtes Notizbuch in der Küche"* — geordnet, vertraut, die App verschwindet hinter der Aufgabe.

Vor jedem Design-Task: `node /Users/florian/.claude/skills/impeccable/scripts/load-context.mjs` ausführen.

## READMEs

`README.md` is English, `README.de.md` is German. A change to one goes into the other in the same PR.
