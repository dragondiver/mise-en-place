import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

const RECIPE = {
  title: "Curryabend",
  servings: 2,
  instructions: ["Alles kochen."],
  ingredients: [
    { name: "Basmatireis", amount: 200, unit: "g" },
    { name: "Joghurt", amount: 150, unit: "g" },
    { name: "Kurkuma", amount: 0.25, unit: "tl" },
    { name: "Limette", amount: 1, unit: "stueck" },
  ],
  components: [
    { name: "Reis", emoji: "🍚", ingredients: [{ name: "Basmatireis", amount: 200, unit: "g" }], instructions: ["Reis garen."] },
    { name: "Raita", emoji: "🥣", ingredients: [{ name: "Joghurt", amount: 150, unit: "g" }], instructions: ["Raita rühren."] },
  ],
};

async function createRecipe(page: Page, data: Record<string, unknown> = RECIPE): Promise<string> {
  const res = await page.request.post("/api/recipes", { data });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

test.describe("Zutaten ohne Komponente (#401)", () => {
  test("Rezeptseite: eigener Reiter und in 'Alle', 0,25 bleibt 0,25", async ({ authedPage: page }) => {
    const id = await createRecipe(page);
    await page.goto(`/de/recipes/${id}`);

    await expect(page.getByRole("listitem").filter({ hasText: "Kurkuma" })).toContainText("0,25");
    await page.getByRole("button", { name: "Weitere Zutaten" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Limette" })).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Basmatireis" })).toHaveCount(0);

    await page.goto(`/en/recipes/${id}`);
    await page.getByRole("button", { name: "More ingredients" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Kurkuma" })).toContainText("0.25");
  });

  test("Küchen-Display: Übersicht und Koch-Ansicht zeigen sie", async ({ authedPage: page }) => {
    const id = await createRecipe(page);
    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(page.getByTestId("kd-bereit")).toContainText("Weitere Zutaten");
    await expect(page.getByTestId("kd-bereit")).toContainText("Limette");

    await page.goto(`/de/kd/recipes/${id}`);
    await expect(page.getByTestId("kd-zutaten")).toContainText("Weitere Zutaten");
    await expect(page.getByTestId("kd-zutaten")).toContainText("Limette");
  });

  test("cook view: a needed ingredient from the others moves to the top (#411)", async ({ authedPage: page }) => {
    const [reis, raita] = RECIPE.components;
    const id = await createRecipe(page, {
      ...RECIPE,
      components: [{ ...reis, instructions: ["Basmatireis mit Limette garen."] }, raita],
    });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(page.getByTestId("kd-zutaten").locator(":scope > div > span, :scope > div:not(:has(span))")).toHaveText([
      "Basmatireis",
      "Limette",
      "Weitere Zutaten",
      "Kurkuma",
    ]);
  });

  test("Quelle ohne http(s) ist Text, kein Link", async ({ authedPage: page }) => {
    const text = await createRecipe(page, { ...RECIPE, sourceUrl: "Ottolenghi Simple S. 42" });
    await page.goto(`/de/recipes/${text}`);
    await expect(page.getByText("Originalquelle: Ottolenghi Simple S. 42")).toBeVisible();
    await expect(page.getByRole("link", { name: "Originalquelle" })).toHaveCount(0);

    const url = await createRecipe(page, { ...RECIPE, sourceUrl: "https://example.com/curry" });
    await page.goto(`/de/recipes/${url}`);
    await expect(page.getByRole("link", { name: "Originalquelle" })).toHaveAttribute("href", "https://example.com/curry");
  });
});
