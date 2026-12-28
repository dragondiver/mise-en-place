/**
 * Import preview with an ingredient that arrived without a name (#408): it is
 * listed and marked, and can be named or left out before importing.
 */
import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import { extractRecipesFromHtml } from "../src/lib/recipe-scraper";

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
    components: (recipe.components ?? []).map((c) => c.ingredients.map((i) => i.name)),
  };
}

const hint = "1 Zutat hat keinen Namen. Trag ihn ein oder lass die Zutat weg.";
/** The visible hint of a card; the announced copy is for screen readers only. */
const cardHint = (page: Page) => page.locator('p[id$="-blocked"]');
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
    await expect(cardHint(page)).toHaveText(hint);
    await expect(page.getByRole("status").filter({ hasText: hint })).toHaveCount(1);
    expect(sent).toHaveLength(0);
  });

  test("eingetragener Name geht in Liste und Komponente mit", async ({ authedPage: page }) => {
    await preview(page, [withComponents()]);
    await nameField(page).fill("Zucker");
    await expect(page.getByText(hint)).toHaveCount(0);
    await expect(cardHint(page)).toHaveCount(0);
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
    await expect(cardHint(page)).toBeVisible();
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
    // Announced through a region that was on the page before the preview.
    await expect(page.getByRole("status").filter({ hasText: hint })).toHaveCount(1);
    await menu.click();
    const field = page.getByRole("textbox", { name: "Name der 1. Zutat (Soße)" });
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

  for (const broken of [{ ingredients: {} }, { ingredients: [], components: {} }]) {
    test(`Übersetzung mit {} statt einer Liste lässt das Original stehen (${Object.keys(broken).join(", ")})`, async ({ authedPage: page }) => {
      await page.route("**/api/recipes/import/translate", (route) =>
        route.fulfill({ json: { recipe: { title: "Cake", instructions: steps, ...broken } } })
      );
      await preview(page, [{ title: "Kuchen", instructions: steps, ingredients: [{ name: "Ei", amount: 2 }] }]);
      await page.getByRole("button", { name: "🌐 Übersetzen" }).click();
      await expect(page.getByText("Übersetzung fehlgeschlagen")).toBeVisible();
      await expect(page.getByRole("list", { name: "Zutaten" })).toContainText("Ei");
    });
  }

  test("während der Übersetzung gesperrt, Weggelassenes bleibt zurückholbar", async ({ authedPage: page }) => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let sent: { ingredients: unknown[]; components: Array<{ ingredients: unknown[] }> } | undefined;
    await page.route("**/api/recipes/import/translate", async (route) => {
      sent = route.request().postDataJSON().recipe;
      await held;
      await route.fulfill({ json: { recipe: sent } });
    });
    await preview(page, [withComponents()]);
    await page.getByRole("button", { name: "2. Zutat weglassen" }).click();
    await page.getByRole("button", { name: "🌐 Übersetzen" }).click();

    await expect(page.getByRole("button", { name: "2. Zutat doch übernehmen" })).toBeDisabled();
    await expect(importButton(page)).toBeDisabled();
    release();
    await expect(page.getByRole("button", { name: "2. Zutat doch übernehmen" })).toBeEnabled();
    // Left-out entries are not sent to the translation.
    expect(sent!.ingredients).toHaveLength(2);
    expect(sent!.components[0].ingredients).toHaveLength(1);

    await page.getByRole("button", { name: "2. Zutat doch übernehmen" }).click();
    await nameField(page).fill("Zucker");
    await importButton(page).click();
    const recipe = await importedRecipe(page);
    expect(recipe.flat).toEqual(["Mehl", "Zucker", "Milch"]);
    expect(recipe.components).toEqual([["Mehl", "Zucker"], ["Milch"]]);
  });

  test("Zutat nur in einer Komponente kommt mit, auch im Menü und bei einer Komponente", async ({ authedPage: page }) => {
    const soup = (title: string) => ({
      title,
      instructions: steps,
      ingredients: [{ name: "Wasser", amount: 1, unit: "l" }],
      components: [{ name: "Einlage", ingredients: [{ amount: null, unit: null }], instructions: steps }],
    });
    await preview(page, [soup("Brühe")]);
    await page.getByRole("textbox", { name: "Name der 2. Zutat" }).fill("Nudeln");
    await importButton(page).click();
    expect((await importedRecipe(page)).flat).toEqual(["Wasser", "Nudeln"]);

    await preview(page, [soup("Brühe"), { title: "Brot", instructions: steps, ingredients: [{ name: "Mehl", amount: "2" }] }]);
    await page.getByRole("textbox", { name: "Name der 2. Zutat (Brühe)" }).fill("Reis");
    await page.getByRole("button", { name: "Zusammen importieren" }).click();
    expect((await importedRecipe(page)).flat).toEqual(["Wasser", "Reis", "Mehl"]);
  });

  test("Komponenten mit null und Mengen als Text werden importiert", async ({ authedPage: page }) => {
    const flour = { name: "Mehl", amount: "1,5", unit: null };
    const salt = { name: "Salz", amount: null, unit: null };
    await preview(page, [
      {
        title: "Fladen",
        instructions: steps,
        ingredients: [flour, salt],
        components: [
          { name: "A", ingredients: [flour, null], instructions: steps },
          { name: "B", ingredients: [salt], instructions: steps },
        ],
      },
    ]);
    // The null entry is shown as an open row, not dropped in silence.
    await expect(cardHint(page)).toHaveCount(0);
    await importButton(page).click();
    await expect(cardHint(page)).toHaveText(hint);
    await page.getByRole("button", { name: "3. Zutat weglassen" }).click();
    await importButton(page).click();
    expect((await importedRecipe(page)).components).toEqual([["Mehl"], ["Salz"]]);
  });
});

test.describe("Importvorschau: unklare Menge und doppelte Zutat", () => {
  const amountHint = "Bei 1 Zutat ist die Menge unklar. Trag eine Zahl ein oder lass die Zutat weg.";

  test("eine Menge wie „ca. 200“ bleibt offen, bis eine Zahl dasteht", async ({ authedPage: page }) => {
    const sent = countCreates(page);
    const flour = { name: "Mehl", amount: "ca. 200", unit: "g" };
    const milk = { name: "Milch", amount: "1/2", unit: "l" };
    await preview(page, [
      {
        title: "Ungefährkuchen",
        instructions: steps,
        ingredients: [flour, milk],
        components: [
          { name: "Teig", ingredients: [flour], instructions: steps },
          { name: "Guss", ingredients: [milk], instructions: steps },
        ],
      },
    ]);
    const list = page.getByRole("list", { name: "Zutaten" });
    await expect(list.getByRole("listitem").first()).toContainText("ca. 200 g");
    const field = page.getByRole("textbox", { name: "Menge der 1. Zutat" });
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription("ca. 200 g Menge unklar, bitte als Zahl");
    await expect(importButton(page)).toHaveAccessibleDescription(amountHint);
    await importButton(page).click();
    await expect(field).toBeFocused();
    await field.fill("1.000");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    expect(sent).toHaveLength(0);

    await field.fill("250");
    await expect(cardHint(page)).toHaveCount(0);
    await importButton(page).click();
    await expect(page).toHaveURL(/\/de\/recipes\/(?!import)[\w-]+$/, { timeout: 8_000 });
    const id = page.url().split("/recipes/")[1];
    const saved = (await (await page.request.get(`/api/recipes/${id}`)).json()) as {
      ingredients: Array<{ amount: number; ingredient: { name: string } }>;
      components: Array<{ ingredients: Array<{ name: string; amount: number }> }>;
    };
    await page.request.delete(`/api/recipes/${id}`);
    expect(saved.ingredients.map((i) => [i.ingredient.name, Number(i.amount)])).toEqual([["Mehl", 250], ["Milch", 0.5]]);
    expect(saved.components.map((c) => Number(c.ingredients[0].amount))).toEqual([250, 0.5]);
  });

  for (const how of ["Importieren", "Zusammen importieren"]) {
    test(`${how}: eine Zutat der flachen Liste kommt nicht doppelt an`, async ({ authedPage: page }) => {
      const oil = { name: "Öl", amount: 4, unit: "el" };
      const half = { name: "", amount: 2, unit: "el" };
      const cake = {
        title: "Doppelt",
        instructions: steps,
        ingredients: [oil],
        components: [
          { name: "Teig", ingredients: [half], instructions: steps },
          { name: "Guss", ingredients: [half], instructions: steps },
        ],
      };
      const side = { title: "Salat", instructions: steps, ingredients: [{ name: "Gurke", amount: 1 }] };
      const single = how === "Importieren";
      await preview(page, single ? [cake] : [cake, side]);
      const fields = page.getByRole("textbox", { name: /^Name der/ });
      await expect(fields).toHaveCount(2);
      for (const field of await fields.all()) await field.fill("Öl");
      await page.getByRole("button", { name: how, exact: true }).first().click();
      await expect(page).toHaveURL(/\/de\/recipes\/(?!import)[\w-]+$/, { timeout: 8_000 });
      const id = page.url().split("/recipes/")[1];
      const saved = (await (await page.request.get(`/api/recipes/${id}`)).json()) as {
        ingredients: Array<{ amount: number; ingredient: { name: string } }>;
      };
      await page.request.delete(`/api/recipes/${id}`);
      expect(saved.ingredients.filter((i) => i.ingredient.name === "Öl").map((i) => Number(i.amount))).toEqual([4]);
    });
  }
});

test.describe("Link-Import: Mengen aus dem Zutatentext (#417)", () => {
  test("„1/2 TL Salz“ wird umgerechnet, „1.000 g Mehl“ fragt nach der Zahl", async ({ authedPage: page }) => {
    // The server only fetches public URLs, so the page is parsed here by the
    // same code and handed to the preview.
    const ld = {
      "@type": "Recipe",
      name: "Brot",
      recipeIngredient: ["1/2 TL Salz", "1.000 g Mehl"],
      recipeInstructions: ["Kneten."],
    };
    const [recipe] = extractRecipesFromHtml(`<script type="application/ld+json">${JSON.stringify(ld)}</script>`);
    // An AI can send the unit inside the amount; it must not show twice.
    recipe.ingredients.push({ name: "Reis", amount: "200 g" as unknown as number, unit: "g" });
    await preview(page, [recipe]);

    const rows = page.getByRole("list", { name: "Zutaten" }).getByRole("listitem");
    await expect(rows.nth(0)).toHaveText(/0,5 TL\s*Salz/);
    await expect(rows.nth(1)).toContainText("1.000 g");
    await expect(rows.nth(1)).toContainText("Mehl");
    await expect(rows.nth(2).locator("span").first()).toHaveText("200 g");
    await page.getByRole("button", { name: "3. Zutat weglassen" }).click();
    const field = page.getByRole("textbox", { name: "Menge der 2. Zutat" });
    await expect(field).toHaveAccessibleDescription("1.000 g Menge unklar, bitte als Zahl");
    await field.fill("1000");
    await importButton(page).click();

    await expect(page).toHaveURL(/\/de\/recipes\/(?!import)[\w-]+$/, { timeout: 8_000 });
    const id = page.url().split("/recipes/")[1];
    const saved = (await (await page.request.get(`/api/recipes/${id}`)).json()) as {
      ingredients: Array<{ amount: number; unit: string; ingredient: { name: string } }>;
    };
    await page.request.delete(`/api/recipes/${id}`);
    expect(saved.ingredients.map((i) => [i.ingredient.name, Number(i.amount), i.unit])).toEqual([
      ["Salz", 0.5, "tl"],
      ["Mehl", 1000, "g"],
    ]);
  });
});
