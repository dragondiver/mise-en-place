/**
 * Import preview with an ingredient that arrived without a name (#408): it is
 * listed and marked, and can be named or left out before importing.
 */
import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

const steps = ["Alles verrühren."];

function withComponents() {
  const nameless = { name: "", amount: 2, unit: "el" };
  const flour = { name: "Mehl", amount: 200, unit: "g" };
  const milk = { name: "Milch", amount: 100, unit: "ml" };
  return {
    title: "Lückenkuchen",
    servings: 4,
    instructions: steps,
    ingredients: [flour, nameless, milk],
    components: [
      { name: "Teig", ingredients: [flour, nameless], instructions: steps },
      { name: "Guss", ingredients: [milk], instructions: steps },
    ],
  };
}

async function preview(page: Page, recipes: unknown[]) {
  await page.route("**/api/recipes/import/preview", (route) => route.fulfill({ json: { recipes } }));
  await page.goto("/de/recipes/import");
  await page.locator('input[type="url"]').fill("https://example.com/luecke");
  await page.getByRole("button", { name: "Vorschau laden" }).click();
}

/** Counts the requests that would create a recipe. */
function countCreates(page: Page) {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === "/api/recipes") sent.push(r.url());
  });
  return sent;
}

async function importedRecipe(page: Page) {
  await expect(page).toHaveURL(/\/de\/recipes\/(?!import)[\w-]+$/, { timeout: 8_000 });
  const id = page.url().split("/recipes/")[1];
  const res = await page.request.get(`/api/recipes/${id}`);
  const recipe = (await res.json()) as {
    ingredients: Array<{ ingredient: { name: string } }>;
    components: Array<{ name: string; ingredients: Array<{ name: string }> }>;
  };
  await page.request.delete(`/api/recipes/${id}`);
  return {
    flat: recipe.ingredients.map((i) => i.ingredient.name),
    components: recipe.components.map((c) => c.ingredients.map((i) => i.name)),
  };
}

const hint = "1 Zutat hat keinen Namen. Trag ihn ein oder lass die Zutat weg.";
const importButton = (page: Page) => page.getByRole("button", { name: "Importieren", exact: true });
const nameField = (page: Page) => page.getByRole("textbox", { name: "Name der 2. Zutat" });

test.describe("Importvorschau: Zutat ohne Name", () => {
  test("listet die Zutaten und sendet nichts, solange der Name fehlt", async ({ authedPage: page }) => {
    const sent = countCreates(page);
    await preview(page, [withComponents()]);

    const list = page.getByRole("list", { name: "Zutaten" });
    await expect(list.getByRole("listitem")).toHaveCount(3);
    await expect(list.getByRole("listitem").first()).toHaveText(/200 g\s*Mehl/);
    await expect(nameField(page)).toHaveAttribute("aria-invalid", "true");
    await expect(nameField(page)).toHaveAccessibleDescription("2 EL Name fehlt");
    await expect(importButton(page)).toHaveAccessibleDescription(hint);

    await importButton(page).click();
    await expect(nameField(page)).toBeFocused();
    await expect(page.getByText(hint)).toBeVisible();
    expect(sent).toHaveLength(0);
  });

  test("eingetragener Name geht in Liste und Komponente mit", async ({ authedPage: page }) => {
    await preview(page, [withComponents()]);
    await nameField(page).fill("Zucker");
    await expect(page.getByText(hint)).toHaveCount(0);
    await importButton(page).click();
    const recipe = await importedRecipe(page);
    expect(recipe.flat).toEqual(["Mehl", "Zucker", "Milch"]);
    expect(recipe.components).toEqual([["Mehl", "Zucker"], ["Milch"]]);
  });

  test("weggelassene Zutat fehlt in Liste und Komponente", async ({ authedPage: page }) => {
    await preview(page, [withComponents()]);
    const omit = page.getByRole("button", { name: "2. Zutat weglassen" });
    await omit.click();
    // Reversible until the import.
    await page.getByRole("button", { name: "2. Zutat doch übernehmen" }).click();
    await expect(page.getByText(hint)).toBeVisible();
    await omit.press("Enter");
    await expect(page.getByText(hint)).toHaveCount(0);

    await importButton(page).click();
    const recipe = await importedRecipe(page);
    expect(recipe.flat).toEqual(["Mehl", "Milch"]);
    expect(recipe.components).toEqual([["Mehl"], ["Milch"]]);
  });

  test("Menü-Import wartet auf den Namen und nimmt ihn mit", async ({ authedPage: page }) => {
    const sent = countCreates(page);
    await preview(page, [
      { title: "Salat", instructions: steps, ingredients: [{ name: "Gurke", amount: 1 }] },
      { title: "Soße", instructions: steps, ingredients: [{ amount: 2, unit: "el" }, { name: "Essig", amount: 1, unit: "el" }] },
    ]);
    const menu = page.getByRole("button", { name: "Zusammen importieren" });
    await expect(menu).toHaveAccessibleDescription(hint);
    await menu.click();
    const field = page.getByRole("textbox", { name: "Name der 1. Zutat" });
    await expect(field).toBeFocused();
    expect(sent).toHaveLength(0);

    await field.fill("Senf");
    await menu.click();
    const recipe = await importedRecipe(page);
    expect(recipe.flat).toEqual(["Gurke", "Senf", "Essig"]);
    expect(recipe.components).toEqual([["Gurke"], ["Senf", "Essig"]]);
  });

  test("Übersetzung ohne Namen wird markiert, nicht abgestürzt", async ({ authedPage: page }) => {
    await page.route("**/api/recipes/import/translate", (route) =>
      route.fulfill({ json: { recipe: { title: "Cake", instructions: steps, ingredients: [{ amount: 2 }] } } })
    );
    await preview(page, [{ title: "Kuchen", instructions: steps, ingredients: [{ name: "Ei", amount: 2 }] }]);
    await page.getByRole("button", { name: "🌐 Übersetzen" }).click();
    await expect(page.getByRole("textbox", { name: "Name der 1. Zutat" })).toHaveAttribute("aria-invalid", "true");
  });
});
