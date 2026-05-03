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
