import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

const SEHR_LANG = Array.from(
  { length: 12 },
  (_, i) => `Satz ${i + 1}: Die Zwiebeln in der großen Pfanne langsam goldbraun anrösten, dann das Fleisch zugeben und alles gut vermengen.`
).join(" ");

const base = { servings: 4, tags: [], ingredients: [{ name: "Reis", amount: 300, unit: "g" }] };

async function createRecipe(page: Page, data: Record<string, unknown>): Promise<string> {
  const res = await page.request.post("/api/recipes", { data });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

const nummer = (page: Page) => page.getByTestId("kd-nummer");
const stand = (page: Page) => page.locator("[data-kd-stand]");
const sende = (page: Page, nachricht: Record<string, unknown>) =>
  page.evaluate((m) => window.postMessage({ quelle: "kd-rueckweg", ...m }, "*"), nachricht);

const sechs = ["Eins.", "Zwei.", "Drei.", "Vier.", "Fünf.", "Sechs."];

test.describe("Schrittsprung (kuechen-display#142)", () => {
  test("Koch-Ansicht: Stand-Attribute, Sprung auf Schritt n, um k, Ziel außerhalb, Pfeiltasten wie bisher", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { ...base, title: "Sprung E2E", instructions: sechs });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await expect(stand(page)).toHaveAttribute("data-kd-ansicht", "schritt");
    await expect(stand(page)).toHaveAttribute("data-kd-schritt", "1");
    await expect(stand(page)).toHaveAttribute("data-kd-schritte", "6");
    await expect(stand(page)).toHaveAttribute("data-kd-seite", "1");
    await expect(stand(page)).toHaveAttribute("data-kd-seiten", "1");
    await expect(stand(page)).toHaveAttribute("data-kd-reiter", "");

    await sende(page, { befehl: "schritt", nummer: 5 });
    await expect(nummer(page)).toHaveText("5");
    await expect(stand(page)).toHaveAttribute("data-kd-schritt", "5");

    await sende(page, { befehl: "um", anzahl: -3 });
    await expect(nummer(page)).toHaveText("2");
    await sende(page, { befehl: "um", anzahl: 2 });
    await expect(nummer(page)).toHaveText("4");

    // Außerhalb des Reiters: nichts passiert.
    await sende(page, { befehl: "schritt", nummer: 7 });
    await sende(page, { befehl: "um", anzahl: 5 });
    await sende(page, { befehl: "um", anzahl: -4 });
    await page.waitForTimeout(300);
    await expect(nummer(page)).toHaveText("4");

    // Fremde Quelle zählt nicht.
    await page.evaluate(() => window.postMessage({ quelle: "irgendwer", befehl: "schritt", nummer: 1 }, "*"));
    await page.waitForTimeout(300);
    await expect(nummer(page)).toHaveText("4");

    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("5");

    // Der gemerkte Stand folgt dem Sprung.
    await sende(page, { befehl: "schritt", nummer: 2 });
    await expect(nummer(page)).toHaveText("2");
    const gemerkt = await page.evaluate(() => JSON.parse(localStorage.getItem("kd-weiterkochen")!));
    expect(gemerkt.steps[0]).toBe(1);
  });

  test("geteilter Schritt: Sprung landet auf Seite 1, Seiten stehen im Stand", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { ...base, title: "Sprung lang E2E", instructions: ["Kurz.", SEHR_LANG, "Ende."] });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await sende(page, { befehl: "schritt", nummer: 2 });
    await expect(nummer(page)).toHaveText("2");
    await expect(stand(page)).toHaveAttribute("data-kd-seite", "1");
    const seiten = Number(await stand(page).getAttribute("data-kd-seiten"));
    expect(seiten).toBeGreaterThan(1);
    await page.keyboard.press("ArrowRight");
    await expect(stand(page)).toHaveAttribute("data-kd-seite", "2");
    // Sprung auf den Schritt, auf dem man schon steht, geht zurück auf Seite 1.
    await sende(page, { befehl: "schritt", nummer: 2 });
    await expect(stand(page)).toHaveAttribute("data-kd-seite", "1");
    // um zählt Schritte, nicht Seiten.
    await sende(page, { befehl: "um", anzahl: 1 });
    await expect(nummer(page)).toHaveText("3");
    await sende(page, { befehl: "um", anzahl: -1 });
    await expect(stand(page)).toHaveAttribute("data-kd-seite", "1");
  });

  test("Reiter: Nummer zählt im offenen Reiter, Reitername im Stand, Reiterwechsel", async ({ authedPage: page }) => {
    const id = await createRecipe(page, {
      ...base,
      title: "Sprung Reiter E2E",
      instructions: [],
      components: [
        { name: "Dressing", ingredients: [{ name: "Öl", amount: 3, unit: "el" }], instructions: ["A.", "B."] },
        { name: "Salat", ingredients: [{ name: "Salat", amount: 1, unit: "stk" }], instructions: ["C.", "D.", "E.", "F."] },
      ],
    });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await expect(stand(page)).toHaveAttribute("data-kd-reiter", "Dressing");
    await expect(stand(page)).toHaveAttribute("data-kd-schritte", "2");
    await sende(page, { befehl: "schritt", nummer: 3 });
    await page.waitForTimeout(300);
    await expect(nummer(page)).toHaveText("1");

    await page.getByRole("tab", { name: /Salat/ }).click();
    await expect(stand(page)).toHaveAttribute("data-kd-reiter", "Salat");
    await expect(stand(page)).toHaveAttribute("data-kd-schritte", "4");
    await sende(page, { befehl: "schritt", nummer: 3 });
    await expect(nummer(page)).toHaveText("3");
    await expect(stand(page)).toHaveAttribute("data-kd-schritt", "3");
  });

  test("Übersicht: Stand-Attribute; Schritt n und um k öffnen die Koch-Ansicht mit den Portionen der Übersicht und überstimmen den gemerkten Stand", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { ...base, title: "Sprung Übersicht E2E", instructions: sechs });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("3");

    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(page.getByTestId("kd-portionen")).toHaveText("4", { timeout: 15_000 });
    await expect(stand(page)).toHaveAttribute("data-kd-ansicht", "uebersicht");
    await expect(stand(page)).toHaveAttribute("data-kd-schritte", "6");
    await expect(stand(page)).not.toHaveAttribute("data-kd-schritt", /.*/);

    // Ziel außerhalb: bleibt auf der Übersicht.
    await sende(page, { befehl: "schritt", nummer: 9 });
    await sende(page, { befehl: "um", anzahl: -1 });
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/overview/);

    await page.getByRole("button", { name: "Eine Portion weniger" }).click();
    await sende(page, { befehl: "schritt", nummer: 5 });
    await expect(nummer(page)).toHaveText("5", { timeout: 15_000 });
    await expect(page).toHaveURL(new RegExp(`/de/kd/recipes/${id}\\?servings=3$`));
    await expect(page.getByText("3 Portionen")).toBeVisible();

    // Wieder von der Übersicht, diesmal mit um 2.
    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(stand(page)).toHaveAttribute("data-kd-ansicht", "uebersicht", { timeout: 15_000 });
    await expect(page.getByTestId("kd-portionen")).toBeVisible();
    await sende(page, { befehl: "um", anzahl: 2 });
    await expect(nummer(page)).toHaveText("2", { timeout: 15_000 });
  });
});
