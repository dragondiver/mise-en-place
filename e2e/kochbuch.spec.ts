import { test, expect } from "./fixtures";

test.describe("Kochbuch", () => {
  test("zeigt Rezepte ohne Hauptzutaten-Urteil und filtert nach Zeit", async ({ authedPage: page }) => {
    const make = async (title: string, ingredient: string, prepTime: number, cookTime: number) => {
      const res = await page.request.post("/api/recipes", {
        data: {
          title,
          servings: 2,
          prepTime,
          cookTime,
          instructions: ["Testen"],
          ingredients: [{ name: ingredient, amount: 1, unit: "stueck" }],
          tags: [],
        },
      });
      expect(res.ok()).toBeTruthy();
    };
    await make("E2E Flinkes Gericht", "E2E-Zucchini", 10, 15);
    await make("E2E Schmorgericht", "E2E-Aubergine", 20, 90);

    await page.goto("/de/kochbuch");
    await expect(page.getByRole("heading", { name: "Kochbuch" })).toBeVisible();
    await expect(page.getByRole("link", { name: "E2E Flinkes Gericht" })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("link", { name: "E2E Schmorgericht" })).toBeVisible();
    // In E2E antwortet die KI nicht (siehe AGENTS.md), neue Rezepte stehen also ohne Urteil da.
    await expect(page.getByRole("heading", { name: "Noch nicht eingeordnet" })).toBeVisible();

    await page.getByTestId("kochbuch-search").fill("schmor");
    await expect(page.getByRole("link", { name: "E2E Schmorgericht" })).toBeVisible();
    await expect(page.getByRole("link", { name: "E2E Flinkes Gericht" })).toHaveCount(0);
    await page.getByTestId("kochbuch-search").fill("");

    await page.getByTestId("filter-quick").click();
    await expect(page.getByRole("link", { name: "E2E Flinkes Gericht" })).toBeVisible();
    await expect(page.getByRole("link", { name: "E2E Schmorgericht" })).toHaveCount(0);
  });
});

test.describe("Kochbuch: Küche, vegetarisch und Saison (#157)", () => {
  test("filtert nach vegetarisch, vegan, gerade Saison und Küche; Rezepte ohne Urteil fallen heraus", async ({ authedPage: page }) => {
    const titles = ["E2E Spargelsuppe", "E2E Gulasch", "E2E Dal", "E2E Neues Rezept"];
    for (const [i, title] of titles.entries()) {
      const res = await page.request.post("/api/recipes", {
        data: { title, servings: 2, instructions: ["Testen"], ingredients: [{ name: `E2E-Profil-${i}`, amount: 1, unit: "stueck" }], tags: [] },
      });
      expect(res.ok()).toBeTruthy();
    }
    // In E2E antwortet die KI nicht (siehe AGENTS.md): Die Urteile kommen aus der Antwort der Kochbuch-API, die der Test ergänzt.
    const profile: Record<string, object> = {
      "E2E Spargelsuppe": { cuisine: "deutsch", vegetarian: true, vegan: false, inSeason: true },
      "E2E Gulasch": { cuisine: "deutsch", vegetarian: false, vegan: false, inSeason: false },
      "E2E Dal": { cuisine: "indisch", vegetarian: true, vegan: true, inSeason: null },
    };
    await page.route("**/api/kochbuch", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.recipes = body.recipes.map((r: { title: string }) => ({ ...r, ...(profile[r.title] ?? {}) }));
      await route.fulfill({ response, json: body });
    });

    await page.goto("/de/kochbuch");
    const link = (name: string) => page.getByRole("link", { name });
    await expect(link("E2E Dal")).toBeVisible({ timeout: 10_000 });
    await expect(link("E2E Neues Rezept")).toBeVisible();

    await page.getByTestId("filter-vegetarian").click();
    await expect(link("E2E Spargelsuppe")).toBeVisible();
    await expect(link("E2E Dal")).toBeVisible();
    await expect(link("E2E Gulasch")).toHaveCount(0);
    await expect(link("E2E Neues Rezept")).toHaveCount(0);

    await page.getByTestId("filter-vegan").click();
    await expect(link("E2E Dal")).toBeVisible();
    await expect(link("E2E Spargelsuppe")).toHaveCount(0);
    await page.getByTestId("filter-vegan").click();

    await page.getByTestId("filter-inSeason").click();
    await expect(link("E2E Spargelsuppe")).toBeVisible();
    await expect(link("E2E Dal")).toHaveCount(0); // Saison unbekannt fällt heraus
    await page.getByTestId("filter-inSeason").click();

    await page.getByTestId("filter-cuisine").selectOption("indisch");
    await expect(link("E2E Dal")).toBeVisible();
    await expect(link("E2E Spargelsuppe")).toHaveCount(0);
    await expect(link("E2E Neues Rezept")).toHaveCount(0);
    await page.getByTestId("filter-cuisine").selectOption("");
    await page.getByTestId("filter-vegetarian").click();
    await expect(link("E2E Neues Rezept")).toBeVisible();
  });
});

test.describe("Startseite Ladefehler", () => {
  test("zeigt bei fehlgeschlagenem Rezepte-Laden einen Fehler statt des Leerzustands", async ({ authedPage: page }) => {
    await page.route(/\/api\/recipes(\?.*)?$/, (route) => route.fulfill({ status: 500, body: "{}" }));
    await page.goto("/de");
    await expect(page.getByText("Rezepte konnten nicht geladen werden.")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Noch keine Rezepte")).toHaveCount(0);
  });

  test("weist bei fehlgeschlagenem Tag-Laden im Filter darauf hin", async ({ authedPage: page }) => {
    await page.route("**/api/tags", (route) => route.fulfill({ status: 500, body: "{}" }));
    await page.goto("/de");
    await page.getByRole("button", { name: "Filter" }).click();
    await expect(page.getByText("Tags konnten nicht geladen werden")).toBeVisible();
  });

  test("ein veralteter, spät scheiternder Abruf legt den Fehler nicht über neuere Daten", async ({ authedPage: page }) => {
    const created = await page.request.post("/api/recipes", {
      data: { title: "E2E Raceeintopf", servings: 2, prepTime: 5, cookTime: 5, instructions: ["Testen"], ingredients: [{ name: "E2E-Linse", amount: 1, unit: "stueck" }], tags: [] },
    });
    expect(created.ok()).toBeTruthy();
    let calls = 0;
    await page.route(/\/api\/recipes(\?.*)?$/, async (route) => {
      calls += 1;
      if (calls === 1) {
        await new Promise((r) => setTimeout(r, 2_000));
        await route.fulfill({ status: 500, body: "{}" }).catch(() => {});
      } else {
        await route.continue().catch(() => {});
      }
    });
    await page.goto("/de");
    await page.getByPlaceholder("Rezepte suchen...").fill("Raceeintopf");
    await expect(page.getByRole("link", { name: "E2E Raceeintopf" })).toBeVisible({ timeout: 10_000 });
    // Auf das Eintreffen der späten Fehlerantwort warten und prüfen, dass sie nichts mehr ändert.
    await page.waitForTimeout(3_000);
    await expect(page.getByText("Rezepte konnten nicht geladen werden.")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "E2E Raceeintopf" })).toBeVisible();
  });

  test("zeigt im Fehlerzustand keine Rezeptzahl", async ({ authedPage: page }) => {
    const created = await page.request.post("/api/recipes", {
      data: { title: "E2E Raceeintopf", servings: 2, prepTime: 5, cookTime: 5, instructions: ["Testen"], ingredients: [{ name: "E2E-Linse", amount: 1, unit: "stueck" }], tags: [] },
    });
    expect(created.ok()).toBeTruthy();
    await page.goto("/de");
    await expect(page.getByText(/^\d+ Rezepte$/)).toBeVisible({ timeout: 10_000 });
    await page.route(/\/api\/recipes(\?.*)?$/, (route) => route.fulfill({ status: 500, body: "{}" }));
    await page.getByPlaceholder("Rezepte suchen...").fill("x");
    await expect(page.getByText("Rezepte konnten nicht geladen werden.")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/^\d+ Rezepte$/)).toHaveCount(0);
  });
});
