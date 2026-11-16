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
});
