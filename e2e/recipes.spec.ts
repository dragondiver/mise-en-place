import { test, expect } from "./fixtures";

test.describe("Recipes", () => {
  test("authenticated user sees recipe list page", async ({ authedPage: page }) => {
    await expect(page).toHaveURL("/de");
    await expect(page.locator("h1")).toBeVisible();
  });

  test("unauthenticated user is redirected to login", async ({ page }) => {
    await page.goto("/de");
    await expect(page).toHaveURL(/login/);
  });

  test("can create a recipe via API and see it in the list", async ({ authedPage: page }) => {
    const res = await page.request.post("/api/recipes", {
      data: {
        title: "E2E Rezept Test",
        servings: 2,
        instructions: ["Testen"],
        ingredients: [{ name: "Wasser", amount: 1, unit: "l" }],
        tags: [],
      },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = await res.json() as { id: string };

    await page.goto("/de");
    await expect(page.locator("text=E2E Rezept Test").first()).toBeVisible({ timeout: 5_000 });

    await page.request.delete(`/api/recipes/${id}`);
  });

  test("recipe detail shows no stray 0 for a time of 0 minutes, but shows a real time", async ({ authedPage: page }) => {
    const res = await page.request.post("/api/recipes", {
      data: {
        title: "Zeit Null Rezept",
        servings: 2,
        instructions: ["Rühren"],
        ingredients: [{ name: "Salz", amount: 1, unit: "prise" }],
        tags: [],
        prepTime: 0,
        cookTime: 25,
      },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = await res.json() as { id: string };

    try {
      await page.goto(`/de/recipes/${id}`);
      await expect(page.getByRole("heading", { name: /Zeit Null Rezept/i })).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText("Kochzeit: 25 Min.")).toBeVisible();
      await expect(page.getByText(/Vorbereitung/)).toHaveCount(0);
      // Ohne den Fix steht "0" als eigener Textknoten in der Zeile der Zeiten.
      await expect(page.locator("div.flex-wrap.gap-4", { hasText: "Kochzeit" })).toHaveText(/^Kochzeit: 25 Min\.$/);
    } finally {
      await page.request.delete(`/api/recipes/${id}`);
    }
  });

  test("recipe detail page loads", async ({ authedPage: page }) => {
    const res = await page.request.post("/api/recipes", {
      data: {
        title: "Detail Test Rezept",
        servings: 4,
        instructions: ["Kochen"],
        ingredients: [{ name: "Salz", amount: 1, unit: "prise" }],
        tags: [],
      },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = await res.json() as { id: string };

    await page.goto(`/de/recipes/${id}`);
    await expect(page.getByRole("heading", { name: /Detail Test Rezept/i })).toBeVisible({ timeout: 10_000 });

    await page.request.delete(`/api/recipes/${id}`);
  });
});

test.describe("Rezept bearbeiten: Fehler der API", () => {
  test("ungültige Eingabe zeigt einen übersetzten Text statt JSON (de, en)", async ({ authedPage: page }) => {
    const res = await page.request.post("/api/recipes", {
      data: {
        title: "Fehlertext Test",
        servings: 2,
        instructions: ["Testen"],
        ingredients: [{ name: "Wasser", amount: 1, unit: "l" }],
        tags: [],
      },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = await res.json() as { id: string };

    for (const [locale, label, save, text] of [
      ["de", "Beschreibung", "Speichern", "Die Eingaben sind unvollständig oder ungültig."],
      ["en", "Description", "Save", "The input is incomplete or invalid."],
    ] as const) {
      await page.goto(`/${locale}/recipes/${id}/edit`);
      // Die Beschreibung darf höchstens 2000 Zeichen haben (RECIPE_LIMITS).
      await page.locator("div").filter({ has: page.getByText(label, { exact: true }) }).locator("textarea").first().fill("x".repeat(2001));
      await page.getByRole("button", { name: save, exact: true }).click();
      await expect(page.getByText(text)).toBeVisible({ timeout: 8_000 });
      await expect(page.getByText(/fieldErrors|description":/)).toHaveCount(0);
    }

    await page.request.delete(`/api/recipes/${id}`);
  });
});
