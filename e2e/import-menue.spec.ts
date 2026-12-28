import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

/** Menu import: the flat list holds the steps of every course (#419). */
async function importMenu(page: Page, recipes: unknown[]) {
  await page.route("**/api/recipes/import/preview", (route) => route.fulfill({ json: { recipes } }));
  await page.goto("/de/recipes/import");
  await page.locator('input[type="url"]').fill("https://example.com/menue");
  await page.getByRole("button", { name: "Vorschau laden" }).click();
  await page.getByRole("button", { name: "Zusammen importieren" }).click();
}

async function savedSteps(page: Page) {
  await expect(page).toHaveURL(/\/de\/recipes\/[0-9a-f-]{36}$/, { timeout: 10_000 });
  const id = page.url().split("/").pop();
  const recipe = (await (await page.request.get(`/api/recipes/${id}`)).json()) as {
    instructions: string[];
    components: Array<{ instructions: string[] }>;
  };
  return { flat: recipe.instructions, courses: recipe.components.map((c) => c.instructions) };
}

const course = (title: string, instructions: string[]) => ({
  title,
  instructions,
  ingredients: [{ name: `${title}-Zutat`, amount: 1 }],
});

test.describe("Menu import (#419)", () => {
  test("saves the steps of all courses", async ({ authedPage: page }) => {
    await importMenu(page, [course("Suppe", ["Suppe kochen."]), course("Braten", ["Anbraten.", "Schmoren."])]);
    const saved = await savedSteps(page);
    expect(saved.flat).toEqual(["Suppe kochen.", "Anbraten.", "Schmoren."]);
    expect(saved.courses).toEqual([["Suppe kochen."], ["Anbraten.", "Schmoren."]]);
  });

  test("accepts a first course without steps", async ({ authedPage: page }) => {
    await importMenu(page, [course("Aperitif", []), course("Braten", ["Schmoren."])]);
    const saved = await savedSteps(page);
    expect(saved.flat).toEqual(["Schmoren."]);
    expect(saved.courses).toEqual([[], ["Schmoren."]]);
  });

  test("shows an error over the step limit and saves nothing", async ({ authedPage: page }) => {
    const many = (prefix: string) => Array.from({ length: 51 }, (_, n) => `${prefix} ${n + 1}.`);
    await importMenu(page, [course("Suppe", many("Rühren")), course("Braten", many("Wenden"))]);
    await expect(page.getByRole("alert").filter({ hasText: "Die Eingaben sind unvollständig oder ungültig." })).toBeVisible();
    await expect(page).toHaveURL(/\/de\/recipes\/import/);
  });
});
