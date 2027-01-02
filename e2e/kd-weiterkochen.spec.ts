import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

function berlinDay(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

async function createRecipe(page: Page, data: Record<string, unknown>): Promise<string> {
  const res = await page.request.post("/api/recipes", { data });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

const curry = {
  title: "Linsencurry E2E",
  servings: 4,
  prepTime: 10,
  cookTime: 30,
  instructions: ["Zwiebel anschwitzen.", "Linsen kochen.", "Spinat unterheben."],
  tags: [],
  ingredients: [
    { name: "Rote Linsen", amount: 250, unit: "g" },
    { name: "Kokosmilch", amount: 400, unit: "ml" },
    { name: "Currypaste", amount: 1, unit: "el" },
    { name: "Salz", amount: 1, unit: "prise" },
  ],
};
const pasta = {
  title: "Pasta E2E",
  servings: 2,
  instructions: ["Wasser kochen.", "Nudeln garen."],
  tags: [],
  ingredients: [{ name: "Spaghetti", amount: 200, unit: "g" }],
};
const KEY = "kd-weiterkochen";

const nummer = (page: Page) => page.getByTestId("kd-nummer");
const zutaten = (page: Page) => page.getByTestId("kd-zutaten");
const weiter = (page: Page) => page.getByTestId("kd-weiterkochen");

test.describe("Koch-Ansicht: Portionen, Zurück, Weiterkochen", () => {
  test("Los mit anderen Portionen, zwei Schritte, zurück, Weiterkochen, Tipp führt in denselben Schritt", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, curry);
    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(page.getByTestId("kd-portionen")).toHaveText("4", { timeout: 15_000 });
    await page.getByRole("button", { name: "Eine Portion weniger" }).click();
    await page.getByRole("button", { name: "Eine Portion weniger" }).click();
    await page.getByRole("link", { name: "Los" }).click();

    await expect(page).toHaveURL(new RegExp(`/de/kd/recipes/${id}\\?servings=2$`));
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await expect(page.getByText("2 Portionen · 40 min")).toBeVisible();
    await expect(zutaten(page)).toContainText("125 g");
    await expect(zutaten(page)).toContainText("200 ml");
    await expect(zutaten(page)).toContainText("1 Prise");
    await page.screenshot({ path: testInfo.outputPath("koch-ansicht.png") });

    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("2");
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("3");

    await page.getByRole("link", { name: "Rezepte" }).click();
    await expect(page).toHaveURL(/\/de\/kd\/recipes$/);
    await expect(weiter(page)).toBeVisible({ timeout: 15_000 });
    await expect(weiter(page)).toContainText("Weiterkochen");
    await expect(weiter(page)).toContainText("Linsencurry E2E");
    await expect(weiter(page)).toContainText("Schritt 3 von 3");
    await page.screenshot({ path: testInfo.outputPath("auswahl-weiterkochen.png") });

    await weiter(page).click();
    await expect(page).toHaveURL(new RegExp(`/de/kd/recipes/${id}$`));
    await expect(nummer(page)).toHaveText("3", { timeout: 15_000 });
    await expect(page.getByText("2 Portionen · 40 min")).toBeVisible();
    await expect(zutaten(page)).toContainText("125 g");
  });

  test("Los beginnt bei Schritt 1, Weiterkochen springt zum gemerkten Schritt, Neuladen behält den Stand (#223)", async ({ authedPage: page }) => {
    const id = await createRecipe(page, curry);
    await page.goto(`/de/kd/recipes/${id}?servings=4`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("3");

    // Los mit dem Knopf: Schritt 1, Portionen aus der Übersicht.
    await page.goto(`/de/kd/recipes/${id}/overview?servings=2`);
    await expect(page.getByTestId("kd-portionen")).toHaveText("2", { timeout: 15_000 });
    await page.getByRole("link", { name: "Los" }).click();
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await expect(page.getByText("2 Portionen · 40 min")).toBeVisible();

    // Neuladen verliert den Stand nicht.
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("2");
    await page.reload();
    await expect(nummer(page)).toHaveText("2", { timeout: 15_000 });

    // Weiterkochen springt zum gemerkten Schritt.
    await page.goto("/de/kd/recipes");
    await weiter(page).click();
    await expect(nummer(page)).toHaveText("2", { timeout: 15_000 });

    // Los mit ArrowRight: ebenfalls Schritt 1.
    await page.goto(`/de/kd/recipes/${id}/overview?servings=2`);
    await expect(page.getByTestId("kd-portionen")).toHaveText("2", { timeout: 15_000 });
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });

    // Sprung mit &schritt= von der Übersicht gilt weiter.
    await page.goto(`/de/kd/recipes/${id}?servings=2&schritt=3`);
    await expect(nummer(page)).toHaveText("3", { timeout: 15_000 });
  });

  test("ein anderes Rezept mit Los ersetzt den Eintrag", async ({ authedPage: page }) => {
    const a = await createRecipe(page, curry);
    const b = await createRecipe(page, pasta);
    await page.goto(`/de/kd/recipes/${a}?servings=4`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("2");

    await page.goto(`/de/kd/recipes/${b}/overview`);
    await page.getByRole("link", { name: "Los" }).click();
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });

    await page.getByRole("link", { name: "Rezepte" }).click();
    await expect(weiter(page)).toContainText("Pasta E2E", { timeout: 15_000 });
    await expect(weiter(page)).toContainText("Schritt 1 von 2");
    await expect(weiter(page)).not.toContainText("Linsencurry");
  });

  test("veralteter Eintrag von gestern erscheint nicht", async ({ authedPage: page }) => {
    const id = await createRecipe(page, curry);
    await page.goto("/de/kd/recipes");
    await expect(page.getByTestId("kd-liste")).toBeVisible({ timeout: 15_000 });
    const entry = (date: string) => ({ recipeId: id, title: "Linsencurry E2E", servings: 2, tab: 0, steps: [1], part: "", total: 3, date });
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(entry(berlinDay(Date.now() - 48 * 3600e3)))]);
    await page.reload();
    await expect(page.getByTestId("kd-liste")).toBeVisible({ timeout: 15_000 });
    await expect(weiter(page)).toHaveCount(0);

    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(entry(berlinDay(Date.now())))]);
    await page.reload();
    await expect(weiter(page)).toContainText("Schritt 2 von 3", { timeout: 15_000 });
  });

  test("kaputter oder unpassender Stand stürzt nicht ab", async ({ authedPage: page }) => {
    const id = await createRecipe(page, curry);
    const today = berlinDay(Date.now());
    await page.goto("/de/kd/recipes");
    await expect(page.getByTestId("kd-liste")).toBeVisible({ timeout: 15_000 });
    await page.evaluate((k) => localStorage.setItem(k, "{kaputt"), KEY);
    await page.reload();
    await expect(page.getByTestId("kd-liste")).toBeVisible({ timeout: 15_000 });
    await expect(weiter(page)).toHaveCount(0);

    // Reiter und Schritt weit hinter dem, was das Rezept hat: auf gültige Werte begrenzt.
    const entry = { recipeId: id, title: "Linsencurry E2E", servings: 3, tab: 7, steps: [99, 99], part: "", total: 3, date: today };
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(entry)]);
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(nummer(page)).toHaveText("3", { timeout: 15_000 });

    // Gemerktes Rezept gibt es nicht mehr: Ladefehler, und der Eintrag ist danach weg.
    await page.request.delete(`/api/recipes/${id}`);
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(page.getByText("Fehler beim Laden")).toBeVisible({ timeout: 15_000 });
    await page.goto("/de/kd/recipes");
    await expect(page.getByTestId("kd-liste")).toBeVisible({ timeout: 15_000 });
    await expect(weiter(page)).toHaveCount(0);
  });

  test("die Adresse gilt für die Portionen, der gemerkte Schritt bleibt", async ({ authedPage: page }) => {
    const id = await createRecipe(page, curry);
    await page.goto(`/de/kd/recipes/${id}?servings=2`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("2");

    await page.goto(`/de/kd/recipes/${id}?servings=8`);
    await expect(nummer(page)).toHaveText("2", { timeout: 15_000 });
    await expect(page.getByText("8 Portionen · 40 min")).toBeVisible();
    await expect(zutaten(page)).toContainText("500 g");

    // Ungültige Angabe: gemerkte Portionen (8).
    await page.goto(`/de/kd/recipes/${id}?servings=101`);
    await expect(page.getByText("8 Portionen · 40 min")).toBeVisible({ timeout: 15_000 });
  });

  test("Client-Navigation von Rezept A zu B schreibt nie B mit dem Titel von A", async ({ authedPage: page }) => {
    const a = await createRecipe(page, curry);
    const b = await createRecipe(page, pasta);
    await page.addInitScript((k) => {
      const log: string[] = [];
      (window as unknown as { __writes: string[] }).__writes = log;
      const orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === k) log.push(value);
        return orig.call(this, key, value);
      };
    }, KEY);
    await page.goto(`/de/kd/recipes/${a}?servings=4`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await page.evaluate((url) => (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push(url), `/de/kd/recipes/${b}?servings=2`);
    await expect(page.getByTestId("kd-zutaten")).toContainText("Spaghetti", { timeout: 15_000 });
    const writes = (await page.evaluate(() => (window as unknown as { __writes: string[] }).__writes)).map((w) => JSON.parse(w) as { recipeId: string; title: string });
    expect(writes.length).toBeGreaterThan(1);
    expect(writes.filter((w) => w.recipeId === b).map((w) => w.title)).toEqual(expect.arrayContaining(["Pasta E2E"]));
    expect(writes.some((w) => w.recipeId === b && w.title !== "Pasta E2E")).toBe(false);
    expect(writes.some((w) => w.recipeId === a && w.title !== "Linsencurry E2E")).toBe(false);
  });

  test("ohne localStorage funktioniert die Koch-Ansicht", async ({ authedPage: page }) => {
    const id = await createRecipe(page, curry);
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new Error("gesperrt");
        },
      });
    });
    await page.goto(`/de/kd/recipes/${id}?servings=2`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("2");
  });
});

test.describe("Platz für die Rückweg-Leiste (oben links bis y 66 frei)", () => {
  test("Koch-Ansicht: ‹ Rezepte ab y 66, mindestens 64 hoch; Zutatenliste und Hinweis passen in 800 px", async ({ authedPage: page }) => {
    const many = {
      title: "Viele Zutaten E2E",
      servings: 4,
      instructions: ["Zutat1 und Zutat2 mischen.", "Fertig."],
      tags: [],
      ingredients: Array.from({ length: 13 }, (_, i) => ({ name: `Zutat${i + 1}`, amount: 1, unit: "g" })),
    };
    const id = await createRecipe(page, many);
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });

    const back = (await page.getByRole("link", { name: "Rezepte" }).boundingBox())!;
    expect(back.y).toBeGreaterThanOrEqual(66);
    expect(back.height).toBeGreaterThanOrEqual(64);

    const liste = page.getByTestId("kd-zutaten");
    await expect(liste.locator("> div")).toHaveCount(13);
    const box = (await liste.boundingBox())!;
    const rest = (await page.getByTestId("kd-rest").boundingBox())!;
    // Mindestens sieben Zeilen sind ganz zu sehen; der Hinweis steht unter der Liste und innerhalb der 800 px.
    const visible = await liste.evaluate((el) => (Array.from(el.children) as HTMLElement[]).filter((r) => r.offsetTop + r.offsetHeight <= el.clientHeight + 1).length);
    expect(visible).toBeGreaterThanOrEqual(7);
    expect(box.y + box.height).toBeLessThanOrEqual(rest.y + 1);
    expect(rest.y + rest.height).toBeLessThanOrEqual(800);
    await expect(page.getByTestId("kd-rest")).toHaveText(`+ ${13 - visible} weitere`);

    // Tipp links im Schrittbereich blättert weiter zurück, der Zurück-Knopf stört nicht.
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("2");
    const schritt = (await page.getByTestId("kd-schritt").boundingBox())!;
    await page.mouse.click(schritt.x + schritt.width * 0.25, schritt.y + schritt.height * 0.5);
    await expect(nummer(page)).toHaveText("1");
  });

  test("Übersicht: ‹ Rezepte ab y 66", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, curry);
    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(page.getByTestId("kd-portionen")).toBeVisible({ timeout: 15_000 });
    const back = (await page.getByRole("link", { name: "Rezepte" }).boundingBox())!;
    expect(back.y).toBeGreaterThanOrEqual(66);
    expect(back.height).toBeGreaterThanOrEqual(64);
    await page.screenshot({ path: testInfo.outputPath("uebersicht.png") });
  });

  test("Auswahl: erste Marke links ab y 72; ohne linke Spalte Suchfeld ab x 184", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, curry);
    await page.request.post(`/api/recipes/${id}/favorite`);
    await page.goto("/de/kd/recipes");
    await expect(page.getByTestId("kd-rezept")).toHaveCount(1, { timeout: 15_000 });
    // Keine linke Spalte: Suchfeld und Mikrofon liegen rechts der Leiste (x 8 bis 168).
    const feld = (await page.locator("#kd-suche").boundingBox())!;
    expect(feld.x).toBeGreaterThanOrEqual(184);
    await page.screenshot({ path: testInfo.outputPath("auswahl-ohne-links.png") });

    const today = berlinDay(Date.now());
    const res = await page.request.post("/api/calendar", { data: { date: today, mealType: "dinner", recipeId: id, servings: 2 } });
    expect(res.ok()).toBeTruthy();
    await page.reload();
    const marke = page.getByTestId("kd-heute-eintrag").first().getByText("Heute Abend");
    await expect(marke).toBeVisible({ timeout: 15_000 });
    expect((await marke.boundingBox())!.y).toBeGreaterThanOrEqual(72);
    await page.screenshot({ path: testInfo.outputPath("auswahl-mit-heute.png") });

    // Mit Weiterkochen steht dessen Marke zuerst, ebenfalls ab y 72.
    await page.evaluate(
      ([k, v]) => localStorage.setItem(k, v),
      [KEY, JSON.stringify({ recipeId: id, title: "Linsencurry E2E", servings: 2, tab: 0, steps: [1], part: "", total: 3, date: today })]
    );
    await page.reload();
    const weiterMarke = weiter(page).getByText("Weiterkochen");
    await expect(weiterMarke).toBeVisible({ timeout: 15_000 });
    expect((await weiterMarke.boundingBox())!.y).toBeGreaterThanOrEqual(72);
    const heute = (await page.getByTestId("kd-heute-eintrag").first().boundingBox())!;
    expect(heute.y + heute.height).toBeLessThanOrEqual(800);
    await page.screenshot({ path: testInfo.outputPath("auswahl-weiterkochen-heute.png") });
  });

  test("Auswahl nur mit Weiterkochen (heute nichts geplant): linke Spalte bleibt", async ({ authedPage: page }) => {
    const id = await createRecipe(page, curry);
    await page.goto("/de/kd/recipes");
    await expect(page.getByTestId("kd-liste")).toBeVisible({ timeout: 15_000 });
    await page.evaluate(
      ([k, v]) => localStorage.setItem(k, v),
      [KEY, JSON.stringify({ recipeId: id, title: "Linsencurry E2E", servings: 2, tab: 0, steps: [0], part: "", total: 3, date: berlinDay(Date.now()) })]
    );
    await page.reload();
    await expect(weiter(page)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("kd-heute-eintrag")).toHaveCount(0);
    expect((await weiter(page).boundingBox())!.x).toBeLessThan(432);
  });

  test("✕ auf der Weiterkochen-Kachel beendet das Weiterkochen ohne Rückfrage (#350)", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, curry);
    await page.goto(`/de/kd/recipes/${id}?servings=4`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("2");

    await page.goto("/de/kd/recipes");
    await expect(weiter(page)).toBeVisible({ timeout: 15_000 });
    const beenden = page.getByTestId("kd-weiterkochen-beenden");
    await expect(beenden).toHaveAccessibleName("Beenden");
    const box = (await beenden.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(48);
    expect(box.height).toBeGreaterThanOrEqual(48);
    await page.screenshot({ path: testInfo.outputPath("weiterkochen-mit-x.png") });

    await beenden.click();
    await expect(weiter(page)).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBeNull();
    // Der Link wurde nicht mitgeklickt: wir sind noch auf der Auswahl.
    await expect(page).toHaveURL(/\/de\/kd\/recipes$/);
    await page.reload();
    await expect(page.getByTestId("kd-liste")).toBeVisible({ timeout: 15_000 });
    await expect(weiter(page)).toHaveCount(0);
  });

  test("Fertig gekocht erscheint erst im letzten Schritt, beendet das Weiterkochen und führt zur Auswahl (#350)", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, curry);
    await page.goto(`/de/kd/recipes/${id}?servings=4`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    const fertig = page.getByTestId("kd-fertig");
    await expect(fertig).toHaveCount(0);
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("2");
    await expect(fertig).toHaveCount(0);
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("3");
    await expect(fertig).toHaveText("Fertig gekocht");
    expect((await fertig.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    // On the kitchen display Camille sits at x 1076 to 1232 (kuechen-display, pi/kiosk-rueckweg/camille.js).
    const box = (await fertig.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(1060);
    await page.screenshot({ path: testInfo.outputPath("fertig-gekocht.png") });
    // Der Stand ist gemerkt, solange nicht beendet.
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).not.toBeNull();

    await fertig.click();
    await expect(page).toHaveURL(/\/de\/kd\/recipes$/);
    await expect(page.getByTestId("kd-liste")).toBeVisible({ timeout: 15_000 });
    await expect(weiter(page)).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBeNull();
  });
});
