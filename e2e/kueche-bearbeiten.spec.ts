import { test, expect } from "./fixtures";

test.describe("Küche am Rezept von Hand setzen (#157)", () => {
  test("Auswahl im Bearbeiten-Formular, Anzeige auf der Rezeptseite, Wahl bleibt nach dem Speichern", async ({ authedPage: page }) => {
    const res = await page.request.post("/api/recipes", {
      data: {
        title: "E2E Kaiserschmarrn",
        servings: 2,
        instructions: ["Backen"],
        ingredients: [{ name: "E2E-Mehl-Küche", amount: 200, unit: "g" }],
        tags: [],
      },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = (await res.json()) as { id: string };

    // Ohne Urteil zeigt die Rezeptseite keine Profilzeile.
    await page.goto(`/de/recipes/${id}`);
    await expect(page.getByRole("heading", { name: "E2E Kaiserschmarrn" })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("recipe-profile")).toHaveCount(0);

    await page.goto(`/de/recipes/${id}/edit`);
    const select = page.getByTestId("recipe-cuisine");
    await expect(select).toBeVisible({ timeout: 10_000 });
    await expect(select).toHaveValue("");
    await expect(select.locator("option")).toHaveCount(12);
    await select.selectOption("deutsch");
    await expect(page.getByText("Von dir gesetzt. Die KI ändert sie nicht mehr.")).toBeVisible();
    await page.getByRole("button", { name: /speichern/i }).last().click();

    await expect(page).toHaveURL(new RegExp(`/de/recipes/${id}$`), { timeout: 10_000 });
    await expect(page.getByTestId("recipe-profile")).toContainText("Küche: Deutsch/österreichisch");

    const body = await (await page.request.get(`/api/recipes/${id}`)).json();
    expect(body).toMatchObject({ cuisine: "deutsch", cuisineManual: true });

    // Zurück auf "keine": bleibt von Hand gesetzt, die Profilzeile verschwindet.
    await page.goto(`/de/recipes/${id}/edit`);
    await expect(page.getByTestId("recipe-cuisine")).toHaveValue("deutsch", { timeout: 10_000 });
    await expect(page.getByText("Von dir gesetzt. Die KI ändert sie nicht mehr.")).toBeVisible();
    await page.getByTestId("recipe-cuisine").selectOption("");
    await page.getByRole("button", { name: /speichern/i }).last().click();
    await expect(page).toHaveURL(new RegExp(`/de/recipes/${id}$`), { timeout: 10_000 });
    await expect(page.getByTestId("recipe-profile")).toHaveCount(0);
    expect(await (await page.request.get(`/api/recipes/${id}`)).json()).toMatchObject({ cuisine: null, cuisineManual: true });

    await page.request.delete(`/api/recipes/${id}`);
  });
});
