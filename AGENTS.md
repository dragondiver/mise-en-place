<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Testing Workflow for Agents

Before claiming a feature is complete, agents MUST run the full regression suite:

```bash
npm run test:regression
```

This runs in order:
1. **Unit tests** (`npm run test`) — validators, helpers, components. No DB needed.
2. **Integration tests** (`npm run test:integration`) — API route handlers against the real Railway test DB. Requires `TEST_DATABASE_URL` in `.env.test.local`.
3. **E2E tests** (`npm run test:e2e`) — full browser flows via Playwright. Requires a running Next.js dev server (started automatically) and `ALLOW_TEST_AUTH=true` (set automatically in `playwright.config.ts`).

### When to run which suite

| Changed | Run |
|---|---|
| Pure logic (validators, helpers) | `npm run test` |
| API route handler | `npm run test:integration` |
| UI component or page | `npm run test:e2e` |
| Anything before push | `npm run test:regression` |

### Adding tests for a new feature

**New API route** → add an integration test in `__tests__/api/<route>.integration.test.ts`. Follow the pattern in `recipes.integration.test.ts`: mock only `auth-helpers`, use real Prisma + Railway test DB, seed with `seedTestFamily()`, clean up with `cleanupTestFamily()`.

**New page or UI flow** → add an E2E spec in `e2e/<feature>.spec.ts`. Use the `authedPage` fixture from `e2e/fixtures.ts` for authenticated flows. Create test data via `page.request.post(...)` at the API level — don't drive data creation through the UI unless that IS the thing being tested.

### E2E test auth

The `/api/auth/test-signin?email=<email>` route is the E2E auth bypass. It:
1. Creates a user + family in the DB if they don't exist
2. Issues a valid NextAuth JWT cookie
3. Redirects to `/de`

It only works when `ALLOW_TEST_AUTH=true`. Never set this in production.

### E2E cleanup

The `/api/auth/test-cleanup?email=<email>` route (DELETE) removes the test user and all their data. The `authedPage` fixture in `e2e/fixtures.ts` calls this automatically in teardown.

If a run is aborted before teardown, leftover users (`e2e-worker-*`, `e2e-remove-target-*`, `*@test.example`) stay in the DB. Clean them out with:

```bash
# Dry-run against prod (Railway)
railway run --service Postgres sh -c \
  'DATABASE_URL="$DATABASE_PUBLIC_URL" npx tsx scripts/cleanup-e2e-users.ts'
# Add --apply to actually delete
```

## Design Context

- **PRODUCT.md** — Strategie: Zielgruppe, Zweck, Markenpersönlichkeit, 5 Design-Prinzipien. Register: `product`.
- **DESIGN.md** — Visuell: Farb-System (OKLCH, Provence-Palette), Typografie (System UI), Spacing, Komponenten, Motion.
- **DESIGN.json** — Maschinenlesbare Tokens (Farben, Radien, Schatten, Motion-Kurven).

North Star: *"Ein gut geführtes Notizbuch in der Küche"* — geordnet, vertraut, die App verschwindet hinter der Aufgabe.

Vor jedem Design-Task: `node /Users/florian/.claude/skills/impeccable/scripts/load-context.mjs` ausführen.
