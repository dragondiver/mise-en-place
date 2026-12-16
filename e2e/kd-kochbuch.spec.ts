import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

async function createRecipe(page: Page, title: string): Promise<string> {
  const res = await page.request.post("/api/recipes", {
    data: { title, servings: 4, instructions: ["Kochen."], tags: [], ingredients: [{ name: "Spaghetti", amount: 200, unit: "g" }] },
  });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

const titles = (page: Page) => page.getByTestId("kd-rezept").locator("b");

test.describe("Küchen-Display: Kochbuch in der Rezeptauswahl (#349)", () => {
  test("dritter Knopf zeigt alle Rezepte flach nach Titel; Filter ohne Urteile lassen nichts übrig; Tipp öffnet die Übersicht", async ({ authedPage: page }) => {
    const zebra = await createRecipe(page, "Zebra-Auflauf E2E");
    await createRecipe(page, "Apfelkuchen E2E");

    await page.goto("/de/kd/recipes");
    const kochbuch = page.getByTestId("kd-liste-kochbuch");
    await expect(kochbuch).toBeVisible({ timeout: 15_000 });
    expect((await kochbuch.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    await expect(page.getByTestId("kd-kochbuch-filter")).toHaveCount(0);

    await kochbuch.click();
    await expect(kochbuch).toHaveAttribute("aria-pressed", "true");
    await expect(titles(page)).toHaveText(["Apfelkuchen E2E", "Zebra-Auflauf E2E"]);
    await expect(page.getByTestId("kd-filter-vegetarian")).toHaveText("Vegetarisch");
    await expect(page.getByTestId("kd-filter-vegan")).toHaveText("Vegan");
    await expect(page.getByTestId("kd-filter-inSeason")).toHaveText("Gerade Saison");
    // Ohne beurteilte Rezepte gibt es keine Küchenzeile.
    await expect(page.locator('[data-testid^="kd-kueche-"]')).toHaveCount(0);
    expect((await page.getByTestId("kd-filter-vegan").boundingBox())!.height).toBeGreaterThanOrEqual(44);

    // "unbekannt" ist nie "ja": mit Filter bleibt nichts übrig, ohne ist alles wieder da.
    await page.getByTestId("kd-filter-vegan").click();
    await expect(page.getByTestId("kd-filter-vegan")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("kd-nichts")).toHaveText("Keine passenden Rezepte.");
    await page.getByTestId("kd-filter-vegan").click();
    await expect(titles(page)).toHaveCount(2);

    // Suche überstimmt das Kochbuch und blendet die Filter aus; leer zeigt es wieder.
    await page.locator("#kd-suche").fill("Zebra");
    await expect(titles(page)).toHaveText(["Zebra-Auflauf E2E"]);
    await expect(page.getByTestId("kd-kochbuch-filter")).toHaveCount(0);
    await page.locator("#kd-suche").fill("");
    await expect(titles(page)).toHaveCount(2);
    await expect(page.getByTestId("kd-kochbuch-filter")).toBeVisible();

    await page.getByTestId("kd-rezept").filter({ hasText: "Zebra-Auflauf E2E" }).click();
    await expect(page).toHaveURL(new RegExp(`/de/kd/recipes/${zebra}/overview$`));
  });

  test("Küchenzeile aus der Antwort, Filter und Küche gehen in die Anfrage, zweites Antippen nimmt sie zurück", async ({ authedPage: page }, testInfo) => {
    const requests: string[] = [];
    const alle = [
      { id: "a", title: "Dal E2E", imageUrl: null, servings: 4, minutes: 30, diet: ["vegetarian", "vegan"], cuisine: "indisch" },
      { id: "b", title: "Spargelsuppe E2E", imageUrl: null, servings: 2, minutes: 45, diet: ["vegetarian"], cuisine: "deutsch" },
      { id: "c", title: "Gulasch E2E", imageUrl: null, servings: 4, minutes: 120, diet: [], cuisine: "deutsch" },
    ];
    await page.route(/\/api\/kd\/recipes\?liste=kochbuch/, async (route) => {
      const url = new URL(route.request().url());
      requests.push(url.search);
      const filters = (url.searchParams.get("filter") ?? "").split(",").filter(Boolean);
      const kueche = url.searchParams.get("kueche");
      const recipes = alle
        .filter((r) => filters.every((f) => r.diet.includes(f)) && (!kueche || r.cuisine === kueche))
        .map(({ diet: _d, cuisine: _c, ...card }) => card);
      await route.fulfill({ json: { mode: "kochbuch", query: "", recipes, cuisines: ["deutsch", "indisch"] } });
    });

    await page.goto("/de/kd/recipes");
    await page.getByTestId("kd-liste-kochbuch").click();
    await expect(titles(page)).toHaveText(["Dal E2E", "Spargelsuppe E2E", "Gulasch E2E"]);
    await expect(page.getByTestId("kd-kueche-deutsch")).toHaveText("Deutsch/österreichisch");
    await expect(page.getByTestId("kd-kueche-indisch")).toHaveText("Indisch");
    await page.screenshot({ path: testInfo.outputPath("kochbuch.png") });

    await page.getByTestId("kd-filter-vegetarian").click();
    await expect(titles(page)).toHaveText(["Dal E2E", "Spargelsuppe E2E"]);
    await page.getByTestId("kd-kueche-deutsch").click();
    await expect(titles(page)).toHaveText(["Spargelsuppe E2E"]);
    await expect(page.getByTestId("kd-kueche-deutsch")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("kd-kueche-indisch")).toHaveAttribute("aria-pressed", "false");
    await page.screenshot({ path: testInfo.outputPath("kochbuch-gefiltert.png") });
    expect(requests.at(-1)).toBe("?liste=kochbuch&filter=vegetarian&kueche=deutsch");

    // Küche wechseln und wieder abwählen, Filter ab.
    await page.getByTestId("kd-kueche-indisch").click();
    await expect(titles(page)).toHaveText(["Dal E2E"]);
    await page.getByTestId("kd-kueche-indisch").click();
    await page.getByTestId("kd-filter-vegetarian").click();
    await expect(titles(page)).toHaveCount(3);
    expect(requests.at(-1)).toBe("?liste=kochbuch");

    // Zurück zu Favoriten: Filterzeile weg.
    await page.getByTestId("kd-liste-favoriten").click();
    await expect(page.getByTestId("kd-kochbuch-filter")).toHaveCount(0);
  });

  test("Fehler der Kochbuch-Abfrage: kurze Meldung, Filter bleiben bedienbar", async ({ authedPage: page }) => {
    await page.route(/\/api\/kd\/recipes\?liste=kochbuch/, (route) => route.fulfill({ status: 500, body: "{}" }));
    await page.goto("/de/kd/recipes");
    await page.getByTestId("kd-liste-kochbuch").click();
    await expect(page.getByTestId("kd-kochbuchfehler")).toHaveText("Kochbuch geht gerade nicht");
    await expect(page.getByTestId("kd-filter-vegan")).toBeVisible();
  });
});
