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

  test("emptied description and times are really gone after saving (#403)", async ({ authedPage: page }) => {
    const res = await page.request.post("/api/recipes", {
      data: {
        title: "Leeren Rezept",
        description: "Alter Text",
        servings: 2,
        prepTime: 15,
        cookTime: 30,
        instructions: ["Kochen"],
        ingredients: [{ name: "Salz", amount: 1, unit: "prise" }],
      },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = await res.json() as { id: string };

    try {
      await page.goto(`/de/recipes/${id}/edit`);
      const description = page.locator("form textarea").first();
      await expect(description).toHaveValue("Alter Text");
      await description.fill("");
      const times = page.getByPlaceholder("Min.");
      await times.nth(0).fill("");
      await times.nth(1).fill("");
      await page.getByRole("button", { name: "Speichern" }).click();
      await page.waitForURL(`**/de/recipes/${id}`);

      const stored = await (await page.request.get(`/api/recipes/${id}`)).json();
      expect(stored).toMatchObject({ description: null, prepTime: null, cookTime: null });
    } finally {
      await page.request.delete(`/api/recipes/${id}`);
    }
  });

  test("the source is in the edit form, can be changed and cleared; a time of 0 shows as 0 (#421)", async ({ authedPage: page }) => {
    const res = await page.request.post("/api/recipes", {
      data: {
        title: "Quelle Rezept",
        servings: 2,
        prepTime: 0,
        instructions: ["Kochen"],
        ingredients: [{ name: "Salz", amount: 1, unit: "prise" }],
        sourceUrl: "Omas Kochbuch, S. 12",
      },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = await res.json() as { id: string };

    try {
      const source = page.getByPlaceholder("Ottolenghi Simple");
      const save = async () => {
        await page.getByRole("button", { name: "Speichern" }).click();
        await page.waitForURL(`**/de/recipes/${id}`);
        return (await page.request.get(`/api/recipes/${id}`)).json();
      };

      await page.goto(`/de/recipes/${id}/edit`);
      await expect(source).toHaveValue("Omas Kochbuch, S. 12");
      await expect(page.getByPlaceholder("Min.").nth(0)).toHaveValue("0");
      await source.fill("https://example.com/neu");
      expect(await save()).toMatchObject({ sourceUrl: "https://example.com/neu", prepTime: 0 });

      await page.goto(`/de/recipes/${id}/edit`);
      await expect(source).toHaveValue("https://example.com/neu");
      await source.fill("");
      expect(await save()).toMatchObject({ sourceUrl: null });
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
