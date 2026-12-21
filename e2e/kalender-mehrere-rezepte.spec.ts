import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

// Kalender und Server rechnen "heute" dann im selben Kalendertag.
test.use({ viewport: { width: 1280, height: 800 }, timezoneId: "Europe/Berlin" });

function berlinToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

async function createRecipe(page: Page, title: string): Promise<string> {
  const res = await page.request.post("/api/recipes", {
    data: { title, servings: 4, instructions: ["Kochen."], tags: [], ingredients: [{ name: "Salz", amount: 1, unit: "prise" }] },
  });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

test.describe("Kalender: mehrere Rezepte in einer Mahlzeit", () => {
  test("Vorspeise und Hauptgang stehen beide im Abendessen, auch im Küchen-Display", async ({ authedPage: page }) => {
    const vorspeise = await createRecipe(page, "Feldsalat E2E");
    await createRecipe(page, "Rinderbraten E2E");
    const plan = await page.request.post("/api/calendar", { data: { date: berlinToday(), mealType: "dinner", recipeId: vorspeise, servings: 4 } });
    expect(plan.ok()).toBeTruthy();

    await page.goto("/de/calendar");
    await expect(page.getByRole("link", { name: "Feldsalat E2E" })).toBeVisible();

    // Die Mahlzeit ist belegt, bietet aber ein weiteres Rezept an.
    await page.getByRole("button", { name: "Weiteres Rezept zum Abendessen" }).click();
    await page.getByLabel("Rezepte suchen", { exact: true }).fill("Rinderbraten");
    await page.getByRole("button", { name: /Rinderbraten E2E/ }).click();

    await expect(page.getByRole("link", { name: "Rinderbraten E2E" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Feldsalat E2E" })).toBeVisible();
    await expect(page.getByTestId("meal-entry").filter({ visible: true })).toHaveCount(2);

    await page.goto("/de/kd/recipes");
    await expect(page.getByTestId("kd-heute-eintrag")).toHaveCount(2);

    // Entfernen trifft nur das eine Rezept.
    await page.goto("/de/calendar");
    await page.getByRole("button", { name: "Feldsalat E2E entfernen" }).click();
    await expect(page.getByRole("link", { name: "Feldsalat E2E" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Rinderbraten E2E" })).toBeVisible();
  });
});
