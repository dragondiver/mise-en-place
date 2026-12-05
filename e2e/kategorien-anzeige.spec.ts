import { test, expect } from "./fixtures";

// Die deutschen Werte bleiben Schlüssel (DB, API); nur die Anzeige wird übersetzt.
test.describe("Kategorien-Anzeige", () => {
  test("Einkaufsliste zeigt die Kategorie je nach Sprache", async ({ authedPage: page }) => {
    const day = new Date().toISOString().slice(0, 10);
    const res = await page.request.post("/api/shopping", {
      data: { name: "E2E Kategorien", startDate: day, endDate: day },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = (await res.json()) as { id: string };

    const add = await page.request.post(`/api/shopping/${id}/items`, {
      data: { ingredientName: "E2E Apfel", amount: 2, unit: "stueck", category: "Obst & Gemüse" },
    });
    expect(add.ok()).toBeTruthy();

    await page.goto("/en/shopping");
    await expect(page.getByText("E2E Apfel")).toBeVisible({ timeout: 8_000 });
    await expect(page.getByText("Fruit & Vegetables")).toBeVisible();
    await expect(page.getByText("Obst & Gemüse")).toHaveCount(0);

    await page.goto("/de/shopping");
    await expect(page.getByText("E2E Apfel")).toBeVisible({ timeout: 8_000 });
    await expect(page.getByText("Obst & Gemüse")).toBeVisible();
    await expect(page.getByText("Fruit & Vegetables")).toHaveCount(0);

    // Der API-Wert bleibt deutsch.
    const cats = await (await page.request.get("/api/categories")).json();
    expect(cats).toContain("Obst & Gemüse");

    await page.request.delete(`/api/shopping?id=${id}`);
  });
});
