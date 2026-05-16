# E2E Regression Suite + Agent Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Playwright E2E tests covering all core user flows, runnable with a single command locally and by agents during feature development.

**Architecture:** Playwright runs `next dev` via `webServer`. A test-only API route (`/api/auth/test-signin`) creates a JWT session cookie directly, bypassing Magic Link / Google OAuth. Each test suite seeds a unique user+family and deletes it via a matching cleanup route. All tests hit the Railway test DB (same as integration tests).

**Tech Stack:** Playwright, `@auth/core/jwt` (already installed via next-auth), Prisma, NextAuth v5, Next.js 16

---

## File Map

| File | Action | Purpose |
|---|---|---|
| `playwright.config.ts` | Create | Playwright config: webServer, baseURL, projects |
| `e2e/fixtures.ts` | Create | Playwright `test` fixture with auto-auth per suite |
| `e2e/login.spec.ts` | Create | Login page UI (form, Google button) |
| `e2e/recipes.spec.ts` | Create | Recipe list + create + detail |
| `e2e/settings.spec.ts` | Create | Profile edit + family invite |
| `e2e/shopping.spec.ts` | Create | Shopping list creation + item check |
| `src/app/api/auth/test-signin/route.ts` | Create | Test auth: creates user+family, sets JWT cookie |
| `src/app/api/auth/test-cleanup/route.ts` | Create | Test teardown: deletes user+family by email |
| `package.json` | Modify | Add `test:e2e` and `test:regression` scripts |
| `AGENTS.md` | Modify | Add testing workflow section for agents |

---

## Task 1: Install Playwright

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Install Playwright**

```bash
npx playwright install --with-deps chromium
npm install --save-dev @playwright/test
```

- [ ] **Step 2: Verify installation**

```bash
npx playwright --version
```

Expected: `Version 1.x.x` printed, no errors.

- [ ] **Step 3: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: install playwright for e2e tests"
```

---

## Task 2: Playwright Config

**Files:**
- Create: `playwright.config.ts`

- [ ] **Step 1: Create `playwright.config.ts`**

```ts
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "on-first-retry",
    locale: "de-DE",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
    env: {
      ALLOW_TEST_AUTH: "true",
    },
  },
});
```

- [ ] **Step 2: Add `test:e2e` and `test:regression` to `package.json` scripts**

In `package.json`, add after the existing `"test:integration"` line:

```json
"test:e2e": "playwright test",
"test:regression": "npm run test && npm run test:integration && npm run test:e2e"
```

- [ ] **Step 3: Commit**

```bash
git add playwright.config.ts package.json
git commit -m "chore: add playwright config and regression script"
```

---

## Task 3: Test Auth Route

Agents and E2E tests need to log in without a real email flow. This route creates (or finds) a test user, builds a NextAuth JWT, and sets it as a cookie — only when `ALLOW_TEST_AUTH=true`.

**Files:**
- Create: `src/app/api/auth/test-signin/route.ts`

- [ ] **Step 1: Create the route**

```ts
import { NextRequest, NextResponse } from "next/server";
import { encode } from "@auth/core/jwt";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  if (process.env.ALLOW_TEST_AUTH !== "true") {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }

  const email = req.nextUrl.searchParams.get("email") ?? "e2e@test.example";

  let user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true, familyId: true, locale: true },
  });

  if (!user) {
    const suffix = email.split("@")[0];
    const family = await prisma.family.create({
      data: { name: `E2E Familie ${suffix}` },
    });
    user = await prisma.user.create({
      data: { email, name: "E2E Tester", familyId: family.id },
      select: { id: true, name: true, email: true, familyId: true, locale: true },
    });
  }

  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET not set");

  const cookieName = req.url.startsWith("https")
    ? "__Secure-authjs.session-token"
    : "authjs.session-token";

  const token = await encode({
    token: {
      sub: user.id,
      name: user.name,
      email: user.email,
      familyId: user.familyId,
      locale: user.locale ?? "de",
    },
    secret,
    salt: cookieName,
    maxAge: 60 * 60,
  });

  const redirectUrl = new URL("/de", req.url);
  const response = NextResponse.redirect(redirectUrl);
  response.cookies.set(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60,
  });
  return response;
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
npx tsc --noEmit
```

Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/auth/test-signin/route.ts
git commit -m "feat: add test-signin route for E2E auth bypass (ALLOW_TEST_AUTH guard)"
```

---

## Task 4: Test Cleanup Route

After each E2E suite, test data must be deleted. This route deletes a user + their family + all associated data by email.

**Files:**
- Create: `src/app/api/auth/test-cleanup/route.ts`

- [ ] **Step 1: Create the route**

```ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function DELETE(req: NextRequest) {
  if (process.env.ALLOW_TEST_AUTH !== "true") {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }

  const email = req.nextUrl.searchParams.get("email");
  if (!email) return NextResponse.json({ error: "email required" }, { status: 400 });

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, familyId: true },
  });

  if (!user) return NextResponse.json({ ok: true, skipped: true });

  const familyId = user.familyId;

  // Clean up in FK-safe order (same pattern as integration test helpers)
  if (familyId) {
    const recipes = await prisma.recipe.findMany({ where: { familyId }, select: { id: true } });
    const recipeIds = recipes.map((r) => r.id);
    if (recipeIds.length > 0) {
      await prisma.recipeTag.deleteMany({ where: { recipeId: { in: recipeIds } } });
      await prisma.recipeIngredient.deleteMany({ where: { recipeId: { in: recipeIds } } });
      await prisma.userFavorite.deleteMany({ where: { recipeId: { in: recipeIds } } });
      await prisma.mealPlan.deleteMany({ where: { recipeId: { in: recipeIds } } });
      await prisma.recipe.deleteMany({ where: { familyId } });
    }
    await prisma.shoppingList.deleteMany({ where: { familyId } });
    await prisma.mealPlan.deleteMany({ where: { familyId } });
    await prisma.invitation.deleteMany({ where: { familyId } });
  }

  await prisma.account.deleteMany({ where: { userId: user.id } });
  await prisma.user.delete({ where: { id: user.id } });

  if (familyId) {
    const remaining = await prisma.user.count({ where: { familyId } });
    if (remaining === 0) await prisma.family.delete({ where: { id: familyId } });
  }

  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
npx tsc --noEmit
```

Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/auth/test-cleanup/route.ts
git commit -m "feat: add test-cleanup route for E2E teardown (ALLOW_TEST_AUTH guard)"
```

---

## Task 5: Playwright Fixtures

A shared `test` fixture that auto-logins before each suite and cleans up after.

**Files:**
- Create: `e2e/fixtures.ts`

- [ ] **Step 1: Create `e2e/fixtures.ts`**

```ts
import { test as base, type Page } from "@playwright/test";

export type TestOptions = {
  email: string;
};

// Returns a unique email for this test worker to avoid collisions
function workerEmail(workerIndex: number) {
  return `e2e-worker-${workerIndex}@test.example`;
}

async function loginAs(page: Page, email: string) {
  await page.goto(`/api/auth/test-signin?email=${encodeURIComponent(email)}`);
  // Route redirects to /de — wait for navigation to settle
  await page.waitForURL("/de", { timeout: 10_000 });
}

async function cleanupUser(page: Page, email: string) {
  const response = await page.request.delete(
    `/api/auth/test-cleanup?email=${encodeURIComponent(email)}`
  );
  if (!response.ok()) {
    console.warn(`Cleanup failed for ${email}: ${response.status()}`);
  }
}

export const test = base.extend<{ authedPage: Page; testEmail: string }>({
  testEmail: async ({}, use, testInfo) => {
    await use(workerEmail(testInfo.workerIndex));
  },

  authedPage: async ({ page, testEmail }, use) => {
    await loginAs(page, testEmail);
    await use(page);
    await cleanupUser(page, testEmail);
  },
});

export { expect } from "@playwright/test";
```

- [ ] **Step 2: Commit**

```bash
git add e2e/fixtures.ts
git commit -m "chore: add playwright test fixture with auto-auth and cleanup"
```

---

## Task 6: Login Page E2E Tests

Tests that the login page renders correctly — no auth needed for this spec.

**Files:**
- Create: `e2e/login.spec.ts`

- [ ] **Step 1: Create `e2e/login.spec.ts`**

```ts
import { test, expect } from "@playwright/test";

test.describe("Login page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/de/login");
  });

  test("shows magic link email input", async ({ page }) => {
    await expect(page.getByRole("textbox", { name: /email/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /magic link/i })).toBeVisible();
  });

  test("shows Google sign-in button", async ({ page }) => {
    await expect(page.getByRole("button", { name: /google/i })).toBeVisible();
  });

  test("shows app name", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Mise en Place" })).toBeVisible();
  });

  test("magic link form accepts email input", async ({ page }) => {
    const input = page.getByRole("textbox", { name: /email/i });
    await input.fill("test@example.com");
    await expect(input).toHaveValue("test@example.com");
  });
});
```

- [ ] **Step 2: Run this spec to verify it passes**

Make sure `next dev` is running in a separate terminal first, then:

```bash
npx playwright test e2e/login.spec.ts
```

Expected: 4 tests pass.

- [ ] **Step 3: Commit**

```bash
git add e2e/login.spec.ts
git commit -m "test(e2e): login page renders magic link form and Google button"
```

---

## Task 7: Recipe E2E Tests

Tests for the main user flow: see recipe list, create a recipe, view its detail.

**Files:**
- Create: `e2e/recipes.spec.ts`

- [ ] **Step 1: Create `e2e/recipes.spec.ts`**

```ts
import { test, expect } from "./fixtures";

test.describe("Recipes", () => {
  test("authenticated user sees recipe list page", async ({ authedPage: page }) => {
    await expect(page).toHaveURL("/de");
    // The page heading — key varies, check for the main nav instead
    await expect(page.locator("nav")).toBeVisible();
  });

  test("unauthenticated user is redirected to login", async ({ page }) => {
    await page.goto("/de");
    await expect(page).toHaveURL(/login/);
  });

  test("can create a recipe via API and see it in the list", async ({ authedPage: page, testEmail }) => {
    // Create recipe via API (faster + more reliable than filling the form)
    const res = await page.request.post("/api/recipes", {
      data: {
        title: `E2E Rezept ${testEmail}`,
        servings: 2,
        instructions: [{ step: 1, text: "Testen" }],
        ingredients: [],
        tags: [],
      },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = await res.json() as { id: string };

    // Reload the page and verify it appears in the list
    await page.goto("/de");
    await expect(page.locator(`text=E2E Rezept`).first()).toBeVisible({ timeout: 5_000 });

    // Clean up the recipe
    await page.request.delete(`/api/recipes/${id}`);
  });

  test("recipe detail page loads", async ({ authedPage: page, testEmail }) => {
    // Create a recipe
    const res = await page.request.post("/api/recipes", {
      data: {
        title: `Detail Test ${testEmail}`,
        servings: 4,
        instructions: [{ step: 1, text: "Kochen" }],
        ingredients: [],
        tags: [],
      },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = await res.json() as { id: string };

    // Navigate to detail
    await page.goto(`/de/recipes/${id}`);
    await expect(page.getByRole("heading", { name: /Detail Test/i })).toBeVisible();

    // Clean up
    await page.request.delete(`/api/recipes/${id}`);
  });
});
```

- [ ] **Step 2: Run this spec**

```bash
npx playwright test e2e/recipes.spec.ts
```

Expected: 4 tests pass.

- [ ] **Step 3: Commit**

```bash
git add e2e/recipes.spec.ts
git commit -m "test(e2e): recipe list, create, and detail page"
```

---

## Task 8: Settings E2E Tests

Tests for the settings page: profile visible, family section visible, invite form present.

**Files:**
- Create: `e2e/settings.spec.ts`

- [ ] **Step 1: Create `e2e/settings.spec.ts`**

```ts
import { test, expect } from "./fixtures";

test.describe("Settings", () => {
  test.beforeEach(async ({ authedPage: page }) => {
    await page.goto("/de/settings");
  });

  test("shows profile section with email", async ({ authedPage: page, testEmail }) => {
    await expect(page.getByText(testEmail)).toBeVisible();
  });

  test("shows family section", async ({ authedPage: page }) => {
    await expect(page.getByRole("heading", { name: /familie/i })).toBeVisible();
  });

  test("invite form is present", async ({ authedPage: page }) => {
    await expect(page.getByRole("textbox", { name: /e-mail/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /einladen/i })).toBeVisible();
  });

  test("invite with unknown email sends invitation (no error)", async ({ authedPage: page }) => {
    const unique = `notexist-${Date.now()}@test.example`;
    await page.getByRole("textbox", { name: /e-mail/i }).fill(unique);
    await page.getByRole("button", { name: /einladen/i }).click();
    await expect(page.getByText(/einladung gesendet/i)).toBeVisible({ timeout: 8_000 });
  });
});
```

Note: The `authedPage` fixture is used via `test.beforeEach` but the fixture must be accessed in the test body for cleanup to run. The `beforeEach` here works because `authedPage` is in the test signature — Playwright runs the fixture setup before each test including those using `beforeEach`.

- [ ] **Step 2: Run this spec**

```bash
npx playwright test e2e/settings.spec.ts
```

Expected: 4 tests pass.

- [ ] **Step 3: Commit**

```bash
git add e2e/settings.spec.ts
git commit -m "test(e2e): settings page profile, family, invite form"
```

---

## Task 9: Shopping E2E Tests

**Files:**
- Create: `e2e/shopping.spec.ts`

- [ ] **Step 1: Create `e2e/shopping.spec.ts`**

```ts
import { test, expect } from "./fixtures";

test.describe("Shopping", () => {
  test("shopping page loads when authenticated", async ({ authedPage: page }) => {
    await page.goto("/de/shopping");
    await expect(page.getByRole("heading", { name: /einkauf/i })).toBeVisible();
  });

  test("can create a shopping list via API and see it", async ({ authedPage: page }) => {
    const today = new Date();
    const endDate = new Date(today);
    endDate.setDate(today.getDate() + 6);

    const res = await page.request.post("/api/shopping", {
      data: {
        name: "E2E Einkaufsliste",
        startDate: today.toISOString(),
        endDate: endDate.toISOString(),
        recipeIds: [],
      },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = await res.json() as { id: string };

    await page.goto("/de/shopping");
    await expect(page.getByText("E2E Einkaufsliste")).toBeVisible({ timeout: 5_000 });

    // Clean up
    await page.request.delete(`/api/shopping/${id}`);
  });
});
```

- [ ] **Step 2: Run this spec**

```bash
npx playwright test e2e/shopping.spec.ts
```

Expected: 2 tests pass.

- [ ] **Step 3: Commit**

```bash
git add e2e/shopping.spec.ts
git commit -m "test(e2e): shopping list page and creation"
```

---

## Task 10: Full Regression Run + AGENTS.md

Wire everything together: one command that runs all test suites. Update AGENTS.md so Claude agents know the full workflow.

**Files:**
- Modify: `AGENTS.md`

- [ ] **Step 1: Run full regression to verify all suites pass**

```bash
npm run test:regression
```

Expected: All unit tests pass, all integration tests pass, all E2E tests pass. No failures.

- [ ] **Step 2: Add testing workflow section to `AGENTS.md`**

Add this section after the existing Design Context section:

```markdown
## Testing Workflow for Agents

Before claiming a feature is complete, agents MUST run the full regression suite:

```bash
npm run test:regression
```

This runs in order:
1. **Unit tests** (`npm run test`) — validators, helpers, components. No DB needed.
2. **Integration tests** (`npm run test:integration`) — API route handlers against the real Railway test DB. Requires `TEST_DATABASE_URL` in `.env.test.local`.
3. **E2E tests** (`npm run test:e2e`) — full browser flows via Playwright. Requires a running Next.js dev server (started automatically) and `ALLOW_TEST_AUTH=true` (set in `playwright.config.ts`'s `webServer.env`).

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

The `/api/auth/test-cleanup?email=<email>` route (DELETE) removes the test user and all their data. The `authedPage` fixture calls this automatically in teardown.
```

- [ ] **Step 3: Commit**

```bash
git add AGENTS.md
git commit -m "docs: add agent testing workflow to AGENTS.md"
```

- [ ] **Step 4: Push**

```bash
git push origin main
```

---

## Self-Review

**Spec coverage:**
- ✅ Regression suite runnable locally: `npm run test:regression`
- ✅ Agents can run E2E tests autonomously: documented in AGENTS.md
- ✅ Login page E2E: login.spec.ts
- ✅ Recipe flow E2E: recipes.spec.ts
- ✅ Settings/invite E2E: settings.spec.ts
- ✅ Shopping E2E: shopping.spec.ts
- ✅ Test auth bypass: test-signin route
- ✅ Test cleanup: test-cleanup route
- ✅ Auth guard (no prod leakage): `ALLOW_TEST_AUTH` check

**Gaps:**
- Calendar page: not covered. Low priority for regression — calendar is date-dependent and tricky to test.
- AI recipe scan: not covered. Requires external API, too brittle for regression.

**Placeholders:** None found.

**Type consistency:** `authedPage` used consistently across all fixtures and specs. `testEmail` is a string fixture, used in specs as `testEmail`. Cleanup route and test-signin route both use `email` query param consistently.
