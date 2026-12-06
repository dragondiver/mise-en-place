import { test, expect } from "./fixtures";

// Issue #287: the import page showed fixed German strings under /en.
// Every assertion pairs the English text with the German one it replaced.

const GERMAN = [
  /zurück/i,
  /zwischenablage/i,
  /als mahlzeit importieren/i,
  /zusammen importieren/i,
  /übersetzen/i,
  /zutaten/i,
  /schritte/i,
  /vorbereitung/i,
  /komponenten erkannt/i,
];

test.describe("Import page in English", () => {
  test("URL tab shows English texts", async ({ authedPage: page }) => {
    await page.goto("/en/recipes/import");
    await expect(page.getByRole("link", { name: "← Back" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Paste link from clipboard" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Load preview" })).toBeVisible();
    await expect(page.getByText(/zurück|zwischenablage/i)).toHaveCount(0);
  });

  test("Text tab shows English placeholder and button", async ({ authedPage: page }) => {
    await page.goto("/en/recipes/import?tab=text");
    await expect(page.getByPlaceholder(/Paste the recipe text here/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Detect recipe" })).toBeVisible();
    await expect(page.getByPlaceholder(/Rezept-Text/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Rezept erkennen" })).toHaveCount(0);
  });

  test("PDF tab shows English drop hint", async ({ authedPage: page }) => {
    await page.goto("/en/recipes/import?tab=pdf");
    await expect(page.getByText("drag · paste (⌘V) · max. 10 MB")).toBeVisible();
    await expect(page.getByText(/ziehen/)).toHaveCount(0);
  });

  test("text that looks like a file shows the English PDF hint", async ({ authedPage: page }) => {
    await page.goto("/en/recipes/import?tab=text");
    await page.getByPlaceholder(/Paste the recipe text here/).fill("scan_of_grandmas_cake_recipe.pdf");
    await page.getByRole("button", { name: "Detect recipe" }).click();
    await expect(page.getByText("This looks like a file")).toBeVisible();
    await expect(page.getByRole("button", { name: "Go to PDF tab" })).toBeVisible();
    await expect(page.getByText(/sieht nach einer Datei aus/)).toHaveCount(0);
  });

  test("recipe cards show English counts, meal import and translate button", async ({ authedPage: page }) => {
    await page.route("/api/recipes/import/preview", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          recipes: [
            {
              title: "Soup",
              servings: 2,
              prepTime: 10,
              cookTime: 20,
              instructions: ["Simmer."],
              ingredients: [{ name: "Water", amount: 1, unit: "l" }],
            },
            {
              title: "Bread",
              servings: 2,
              instructions: ["Bake.", "Serve."],
              ingredients: [
                { name: "Flour", amount: 500, unit: "g" },
                { name: "Salt", amount: 1, unit: "TL" },
              ],
            },
          ],
        }),
      })
    );

    await page.goto("/en/recipes/import");
    await page.locator('input[type="url"]').fill("https://example.com/soup-and-bread");
    await page.getByRole("button", { name: "Load preview" }).click();

    await expect(page.getByText("Import as a meal")).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("button", { name: "Import together" })).toBeVisible();
    await expect(page.getByText("1 ingredient · 1 step · 10 min prep · 20 min cooking")).toBeVisible();
    await expect(page.getByText("2 ingredients · 2 steps", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "🌐 Translate" }).first()).toBeVisible();

    const body = page.locator("body");
    for (const pattern of GERMAN) await expect(body).not.toContainText(pattern);
  });

  test("translate failure and missing ingredients show English messages", async ({ authedPage: page }) => {
    await page.route("/api/recipes/import/preview", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          recipes: [{ title: "Empty", servings: 2, instructions: ["Cook."], ingredients: [] }],
        }),
      })
    );
    await page.route("/api/recipes/import/translate", (route) =>
      route.fulfill({ status: 500, contentType: "application/json", body: "{}" })
    );

    await page.goto("/en/recipes/import");
    await page.locator('input[type="url"]').fill("https://example.com/empty");
    await page.getByRole("button", { name: "Load preview" }).click();
    await expect(page.getByText("Empty", { exact: true })).toBeVisible({ timeout: 5_000 });

    await page.getByRole("button", { name: "🌐 Translate" }).click();
    await expect(page.getByText("Translation failed")).toBeVisible();

    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.getByText("The recipe has no ingredients and was not imported.")).toBeVisible();
    await expect(page.getByText(/nicht importiert|fehlgeschlagen/)).toHaveCount(0);
  });
});
