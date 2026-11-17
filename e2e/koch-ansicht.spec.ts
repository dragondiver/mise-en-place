import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

async function createRecipe(page: Page, data: Record<string, unknown>): Promise<string> {
  const res = await page.request.post("/api/recipes", { data });
  expect(res.ok()).toBeTruthy();
  const { id } = (await res.json()) as { id: string };
  return id;
}

const withComponents = {
  title: "Kürbisrisotto E2E",
  servings: 4,
  prepTime: 20,
  cookTime: 30,
  instructions: [],
  tags: [],
  ingredients: [
    { name: "Zwiebel", amount: 1, unit: "stueck" },
    { name: "Olivenöl", amount: 2, unit: "el" },
    { name: "Risottoreis", amount: 300, unit: "g" },
    { name: "Weißwein", amount: 150, unit: "ml" },
    { name: "Hokkaido", amount: 600, unit: "g" },
    { name: "Paprika", amount: 1, unit: "tl" },
  ],
  components: [
    {
      name: "Risotto",
      ingredients: [
        { name: "Zwiebel", amount: 1, unit: "stueck" },
        { name: "Olivenöl", amount: 2, unit: "el" },
        { name: "Risottoreis", amount: 300, unit: "g" },
        { name: "Weißwein", amount: 150, unit: "ml" },
      ],
      instructions: [
        "Zwiebel fein würfeln und in Olivenöl glasig dünsten.",
        "Risottoreis einstreuen und mit Weißwein ablöschen.",
        "Unter Rühren garen.",
      ],
    },
    {
      name: "Ofenkürbis",
      ingredients: [
        { name: "Hokkaido", amount: 600, unit: "g" },
        { name: "Olivenöl", amount: 2, unit: "el" },
        { name: "Paprika", amount: 1, unit: "tl" },
      ],
      instructions: ["Hokkaido in Spalten schneiden.", "Mit Paprika und Olivenöl mischen und rösten."],
    },
  ],
};

const flat = {
  title: "Pfannkuchen E2E",
  servings: 4,
  instructions: ["Mehl, Eier und Milch verrühren.", "Teig quellen lassen.", "In Butter ausbacken."],
  tags: [],
  ingredients: [
    { name: "Mehl", amount: 250, unit: "g" },
    { name: "Eier", amount: 3, unit: "stueck" },
    { name: "Milch", amount: 500, unit: "ml" },
    { name: "Butter", amount: 20, unit: "g" },
  ],
};

async function noVerticalScroll(page: Page) {
  const m = await page.evaluate(() => ({
    doc: document.documentElement.scrollHeight,
    body: document.body.scrollHeight,
    inner: window.innerHeight,
  }));
  expect(m.doc).toBeLessThanOrEqual(m.inner);
  expect(m.body).toBeLessThanOrEqual(m.inner);
  await page.mouse.wheel(0, 500);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

const nummer = (page: Page) => page.getByTestId("kd-nummer");
const needed = (page: Page) => page.locator('[data-testid="kd-zutaten"] [data-needed="true"] span');

test.describe("Koch-Ansicht", () => {
  test("Rezept mit zwei Komponenten: Reiter, Blättern, Zutaten oben", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, withComponents);
    await page.goto(`/de/kd/recipes/${id}`);

    // Keine Navigation der übrigen App.
    await expect(page.getByTestId("kd-schritt")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("nav")).toHaveCount(0);
    await expect(page.getByRole("tab")).toHaveCount(2);
    await expect(page.getByRole("tab", { name: /Risotto/ })).toHaveAttribute("aria-selected", "true");

    await expect(nummer(page)).toHaveText("1");
    // Benötigte stehen oben, in Rezeptreihenfolge, danach der Rest.
    await expect(needed(page)).toHaveText(["Zwiebel", "Olivenöl"]);
    const rows = page.locator('[data-testid="kd-zutaten"] > div span');
    await expect(rows).toHaveText(["Zwiebel", "Olivenöl", "Risottoreis", "Weißwein"]);

    // Weiter per Tipp auf die rechte Hälfte, zurück per Tipp links.
    const schritt = page.getByTestId("kd-schritt");
    const box = (await schritt.boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.5);
    await expect(nummer(page)).toHaveText("2");
    await expect(needed(page)).toHaveText(["Risottoreis", "Weißwein"]);
    await expect(rows).toHaveText(["Risottoreis", "Weißwein", "Zwiebel", "Olivenöl"]);

    // Reiterwechsel: anderer Stand, andere Zutaten; der erste Reiter behält Schritt 2.
    await page.getByRole("tab", { name: /Ofenkürbis/ }).click();
    await expect(nummer(page)).toHaveText("1");
    await expect(needed(page)).toHaveText(["Hokkaido"]);
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.5);
    await expect(nummer(page)).toHaveText("2");
    await expect(needed(page)).toHaveText(["Olivenöl", "Paprika"]);

    await page.getByRole("tab", { name: /Risotto/ }).click();
    await expect(nummer(page)).toHaveText("2");
    await page.getByRole("tab", { name: /Ofenkürbis/ }).click();
    await expect(nummer(page)).toHaveText("2");

    // Linke Hälfte: zurück. Am Anfang bleibt es bei 1.
    await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.5);
    await expect(nummer(page)).toHaveText("1");
    await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.5);
    await expect(nummer(page)).toHaveText("1");

    await noVerticalScroll(page);
    await page.screenshot({ path: testInfo.outputPath("koch-ansicht-reiter.png") });

    await page.request.delete(`/api/recipes/${id}`);
  });

  test("Wischen: nach links weiter, nach rechts zurück", async ({ authedPage: page }) => {
    const id = await createRecipe(page, flat);
    await page.goto(`/de/kd/recipes/${id}`);
    const schritt = page.getByTestId("kd-schritt");
    await expect(schritt).toBeVisible({ timeout: 15_000 });
    const box = (await schritt.boundingBox())!;
    const y = box.y + box.height / 2;

    await page.mouse.move(box.x + 500, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, y, { steps: 5 });
    await page.mouse.up();
    await expect(nummer(page)).toHaveText("2");

    await page.mouse.move(box.x + 200, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 500, y, { steps: 5 });
    await page.mouse.up();
    await expect(nummer(page)).toHaveText("1");

    await page.request.delete(`/api/recipes/${id}`);
  });

  test("Rezept ohne Komponenten: keine Reiterzeile, alle Zutaten, kein Rollen", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, flat);
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(page.getByTestId("kd-schritt")).toBeVisible({ timeout: 15_000 });

    await expect(page.getByRole("tab")).toHaveCount(0);
    await expect(page.getByRole("tablist")).toHaveCount(0);
    await expect(nummer(page)).toHaveText("1");
    await expect(page.getByTestId("kd-text")).toHaveText("Mehl, Eier und Milch verrühren.");
    await expect(needed(page)).toHaveText(["Mehl", "Eier", "Milch"]);
    await expect(page.locator('[data-testid="kd-zutaten"] > div')).toHaveCount(4);

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("3");
    await expect(needed(page)).toHaveText(["Butter"]);

    await noVerticalScroll(page);
    await page.screenshot({ path: testInfo.outputPath("koch-ansicht-ohne-reiter.png") });

    await page.request.delete(`/api/recipes/${id}`);
  });

  test("viele Zutaten: rollen senkrecht, benötigte oben, „+ n weitere“ zählt das Verborgene", async ({ authedPage: page }) => {
    const many = {
      ...flat,
      title: "Viele Zutaten E2E",
      instructions: ["Den Zimt zur Milch geben."],
      ingredients: Array.from({ length: 11 }, (_, i) => ({ name: `Zutat${i + 1}`, amount: 1, unit: "g" })).concat([
        { name: "Zimt", amount: 1, unit: "tl" },
        { name: "Milch", amount: 1, unit: "l" },
      ] as never[]),
    };
    const id = await createRecipe(page, many);
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(page.getByTestId("kd-schritt")).toBeVisible({ timeout: 15_000 });
    await expect(needed(page)).toHaveText(["Zimt", "Milch"]);
    const rows = page.locator('[data-testid="kd-zutaten"] > div');
    await expect(rows).toHaveCount(13);
    // Ein Teil der Zeilen liegt unter dem sichtbaren Rand; der Hinweis zählt genau diese.
    const below = await page.getByTestId("kd-zutaten").evaluate((el) =>
      (Array.from(el.children) as HTMLElement[]).filter((r) => r.offsetTop + r.offsetHeight > el.scrollTop + el.clientHeight + 1).length
    );
    expect(below).toBeGreaterThan(0);
    await expect(page.getByTestId("kd-rest")).toHaveText(`+ ${below} weitere`);
    await noVerticalScroll(page);
    await page.request.delete(`/api/recipes/${id}`);
  });
});
