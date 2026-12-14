import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

const base = {
  servings: 4,
  tags: [],
  instructions: ["Kochen."],
  ingredients: [{ name: "Reis", amount: 300, unit: "g" }],
};

async function createRecipe(page: Page, title: string): Promise<string> {
  const res = await page.request.post("/api/recipes", { data: { ...base, title } });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

// Nährwerte setzt sonst nur die KI-Schätzung (im E2E ohne Schlüssel); hier kommen sie in der Antwort an.
async function mitNaehrwerten(page: Page, id: string, werte: Record<string, string | null>) {
  await page.route(`**/api/recipes/${id}`, async (route) => {
    const res = await route.fetch();
    const json = (await res.json()) as Record<string, unknown>;
    await route.fulfill({ response: res, json: { ...json, ...werte } });
  });
}

const zeile = (page: Page) => page.getByTestId("kd-naehrwerte");

test.describe("Nährwerte auf der Übersicht (#321)", () => {
  test("alle Werte pro Portion, bleiben beim Portionswechsel gleich", async ({ authedPage: page }) => {
    const id = await createRecipe(page, "Nährwerte voll E2E");
    await mitNaehrwerten(page, id, {
      caloriesPerServing: "523.60",
      proteinPerServing: "31.25",
      fatPerServing: "18.04",
      saturatedFatPerServing: "6.50",
      carbsPerServing: "60.00",
      sugarPerServing: "9.96",
      fiberPerServing: "7.30",
    });
    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(page.getByTestId("kd-portionen")).toHaveText("4", { timeout: 15_000 });
    await expect(zeile(page)).toContainText("pro Portion");
    await expect(zeile(page)).toContainText("~524 kcal");
    await expect(zeile(page)).toContainText("Eiweiß 31.3 g");
    await expect(zeile(page)).toContainText("Fett 18.0 g");
    await expect(zeile(page)).toContainText("ges. Fettsäuren 6.5 g");
    await expect(zeile(page)).toContainText("Kohlenhydrate 60.0 g");
    await expect(zeile(page)).toContainText("Zucker 10.0 g");
    await expect(zeile(page)).toContainText("Ballaststoffe 7.3 g");

    const vorher = await zeile(page).textContent();
    await page.getByRole("button", { name: "Eine Portion mehr" }).click();
    await expect(page.getByTestId("kd-portionen")).toHaveText("5");
    await expect(zeile(page)).toHaveText(vorher ?? "");
  });

  test("nur vorhandene Werte", async ({ authedPage: page }) => {
    const id = await createRecipe(page, "Nährwerte teil E2E");
    await mitNaehrwerten(page, id, { caloriesPerServing: "400", proteinPerServing: "25" });
    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(zeile(page)).toContainText("~400 kcal", { timeout: 15_000 });
    await expect(zeile(page)).toContainText("Eiweiß 25.0 g");
    await expect(zeile(page)).not.toContainText("Fett");
    await expect(zeile(page)).not.toContainText("Zucker");
  });

  test("ohne Werte keine Zeile", async ({ authedPage: page }) => {
    const id = await createRecipe(page, "Nährwerte leer E2E");
    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(page.getByTestId("kd-portionen")).toHaveText("4", { timeout: 15_000 });
    await expect(zeile(page)).toHaveCount(0);
  });
});
