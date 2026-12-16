import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

/** Heute als Kalendertag in Berlin, wie der Server ihn rechnet. */
function berlinToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

async function createRecipe(page: Page, data: Record<string, unknown>): Promise<string> {
  const res = await page.request.post("/api/recipes", { data });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

async function favorite(page: Page, id: string) {
  expect((await page.request.post(`/api/recipes/${id}/favorite`)).ok()).toBeTruthy();
}

async function plan(page: Page, mealType: string, recipeId: string, servings: number) {
  const res = await page.request.post("/api/calendar", { data: { date: berlinToday(), mealType, recipeId, servings } });
  expect(res.ok()).toBeTruthy();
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

const kuerbis = {
  title: "Kürbissuppe E2E",
  servings: 4,
  instructions: ["Kochen."],
  tags: [],
  ingredients: [
    { name: "Hokkaido", amount: 1, unit: "stueck" },
    { name: "Brühe", amount: 800, unit: "ml" },
  ],
};

const pasta = {
  title: "Pasta E2E",
  servings: 2,
  instructions: ["Kochen."],
  tags: [],
  ingredients: [{ name: "Spaghetti", amount: 200, unit: "g" }],
};

const rows = (page: Page) => page.getByTestId("kd-rezept");
const titles = (page: Page) => page.getByTestId("kd-rezept").locator("b");

async function noVerticalScroll(page: Page) {
  const m = await page.evaluate(() => ({ doc: document.documentElement.scrollHeight, inner: window.innerHeight }));
  expect(m.doc).toBeLessThanOrEqual(m.inner);
}

test.describe("Rezeptauswahl", () => {
  test("nichts geplant: keine linke Spalte, Favoriten dreispaltig, Mikrofon-Vertrag", async ({ authedPage: page }, testInfo) => {
    const a = await createRecipe(page, curry);
    const b = await createRecipe(page, pasta);
    await createRecipe(page, kuerbis); // kein Favorit
    await favorite(page, a);
    await favorite(page, b);

    await page.goto("/de/kd/recipes");
    await expect(rows(page)).toHaveCount(2, { timeout: 15_000 });
    await expect(page.locator("nav")).toHaveCount(0);
    await expect(page.getByTestId("kd-heute")).toHaveCount(0);
    await expect(page.getByText("Favoriten", { exact: true })).toBeVisible();
    await expect(titles(page)).toHaveText(["Linsencurry E2E", "Pasta E2E"]);
    await expect(rows(page).first()).toContainText("4 Portionen · 40 min");
    await expect(rows(page).nth(1)).toContainText("2 Portionen");

    const cols = await page.getByTestId("kd-liste").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    expect(cols).toBe(3);

    // Vertrag mit der Kiosk-Erweiterung: Knopf nennt die id des Suchfelds, Feld ist type=search.
    const mikro = page.locator("[data-kd-diktat]");
    await expect(mikro).toHaveCount(1);
    await expect(mikro).toHaveAttribute("data-kd-diktat", "kd-suche");
    const feld = page.locator("#kd-suche");
    await expect(feld).toHaveAttribute("type", "search");
    // globals.css setzt für input sonst max(16px, 1em) !important.
    expect(await feld.evaluate((el) => getComputedStyle(el).fontSize)).toBe("28px");
    await expect(feld).not.toBeFocused();
    await mikro.click();
    await expect(feld).toBeFocused();

    // Rückweg-Leiste des Kiosks (kuechen-display#99) endet bei x 371; Suchfeld und Mikrofon beginnen rechts davon,
    // und das Feld bleibt breit genug für eine Zeile.
    const kanten = await page.evaluate(() => {
      const r = (el: Element | null) => el!.getBoundingClientRect();
      const f = r(document.querySelector("#kd-suche"));
      const m = r(document.querySelector("[data-kd-diktat]"));
      return { feldLinks: f.left, feldBreite: f.width, feldHoehe: f.height, mikroLinks: m.left };
    });
    testInfo.annotations.push({ type: "kanten", description: JSON.stringify(kanten) });
    expect(kanten.feldLinks).toBeGreaterThanOrEqual(371 + 12);
    expect(kanten.mikroLinks).toBeGreaterThanOrEqual(371 + 12);
    expect(kanten.feldBreite).toBeGreaterThan(500);
    expect(kanten.feldHoehe).toBeLessThanOrEqual(64);

    await noVerticalScroll(page);
    await page.screenshot({ path: testInfo.outputPath("auswahl-ohne-plan.png") });
  });

  test("Neueste antippen zeigt die zuletzt angelegten Rezepte, Favoriten wieder die Favoriten (#341)", async ({ authedPage: page }) => {
    const a = await createRecipe(page, curry);
    await createRecipe(page, pasta);
    await createRecipe(page, kuerbis); // zuletzt angelegt, kein Favorit
    await favorite(page, a);

    await page.goto("/de/kd/recipes");
    const favoriten = page.getByTestId("kd-liste-favoriten");
    const neueste = page.getByTestId("kd-liste-neueste");
    await expect(titles(page)).toHaveText(["Linsencurry E2E"], { timeout: 15_000 });
    await expect(favoriten).toHaveAttribute("aria-pressed", "true");
    await expect(neueste).toHaveAttribute("aria-pressed", "false");
    expect((await neueste.boundingBox())!.height).toBeGreaterThanOrEqual(48);

    await neueste.click();
    await expect(neueste).toHaveAttribute("aria-pressed", "true");
    await expect(titles(page)).toHaveText(["Kürbissuppe E2E", "Pasta E2E", "Linsencurry E2E"]);

    // Suche zeigt Treffer; leert man das Feld, kommt die zuletzt gewählte Liste zurück.
    await page.locator("#kd-suche").fill("Pasta");
    await expect(titles(page)).toHaveText(["Pasta E2E"]);
    await expect(neueste).toHaveCount(0);
    await page.locator("#kd-suche").fill("");
    await expect(titles(page)).toHaveText(["Kürbissuppe E2E", "Pasta E2E", "Linsencurry E2E"]);

    await page.getByTestId("kd-liste-favoriten").click();
    await expect(titles(page)).toHaveText(["Linsencurry E2E"]);
    await noVerticalScroll(page);
  });

  test("heute geplant: links Mittag und Abend übereinander, Tipp öffnet die Übersicht mit den Portionen des Plans", async ({ authedPage: page }, testInfo) => {
    const a = await createRecipe(page, curry);
    const b = await createRecipe(page, pasta);
    await favorite(page, a);
    await plan(page, "dinner", a, 2);
    await plan(page, "lunch", b, 3);

    await page.goto("/de/kd/recipes");
    const heute = page.getByTestId("kd-heute-eintrag");
    await expect(heute).toHaveCount(2, { timeout: 15_000 });
    await expect(heute.nth(0)).toContainText("Heute Mittag");
    await expect(heute.nth(0)).toContainText("Pasta E2E");
    await expect(heute.nth(0)).toContainText("3 Portionen");
    await expect(heute.nth(1)).toContainText("Heute Abend");
    await expect(heute.nth(1)).toContainText("2 Portionen · 40 min");
    const cols = await page.getByTestId("kd-liste").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    expect(cols).toBe(2);
    await page.screenshot({ path: testInfo.outputPath("auswahl-mit-plan.png") });

    await heute.nth(1).click();
    await expect(page).toHaveURL(new RegExp(`/de/kd/recipes/${a}/overview\\?plan=2$`));
    await expect(page.getByTestId("kd-portionen")).toHaveText("2");
    await expect(page.getByText("Wochenplan 2 · Rezept 4")).toBeVisible();
  });

  test("Tipp auf einen Favoriten: Übersicht mit den Portionen des Rezepts", async ({ authedPage: page }) => {
    const a = await createRecipe(page, curry);
    await favorite(page, a);
    await page.goto("/de/kd/recipes");
    await rows(page).first().click();
    await expect(page).toHaveURL(new RegExp(`/de/kd/recipes/${a}/overview$`));
    await expect(page.getByTestId("kd-portionen")).toHaveText("4");
    await expect(page.getByText("Rezept 4", { exact: true })).toBeVisible();
    await expect(page.getByText("Wochenplan")).toHaveCount(0);
  });

  test("Suche: Titel, Zutat, von außen gesetzter Wert, nichts gefunden, ×", async ({ authedPage: page }) => {
    const a = await createRecipe(page, curry);
    await createRecipe(page, kuerbis); // nur über die Suche zu finden
    await favorite(page, a);

    await page.goto("/de/kd/recipes");
    await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
    const feld = page.locator("#kd-suche");

    // Titel, getippt.
    await feld.fill("kürbiss");
    await expect(page.getByText("Treffer", { exact: true })).toBeVisible();
    await expect(titles(page)).toHaveText(["Kürbissuppe E2E"]);

    // Zutat, so gesetzt wie es die Kiosk-Erweiterung tut: value plus input-Ereignis.
    await feld.evaluate((el: HTMLInputElement) => {
      el.value = "Kokosmilch";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(titles(page)).toHaveText(["Linsencurry E2E"]);

    // Zutat Hokkaido steckt nur in einem Rezept, das kein Favorit ist.
    await feld.evaluate((el: HTMLInputElement) => {
      el.value = "Hokkaido";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(titles(page)).toHaveText(["Kürbissuppe E2E"]);

    await feld.fill("qqqqq");
    await expect(page.getByTestId("kd-nichts")).toHaveText("Nichts gefunden für „qqqqq“");

    await page.getByRole("button", { name: "Suche leeren" }).click();
    await expect(feld).toHaveValue("");
    await expect(feld).toBeFocused();
    await expect(page.getByText("Favoriten", { exact: true })).toBeVisible();
    await expect(titles(page)).toHaveText(["Linsencurry E2E"]);
    await expect(page.getByRole("button", { name: "Suche leeren" })).toHaveCount(0);
  });

  test("Suche scheitert: Heute und Favoriten bleiben, Meldung in der Liste, nächste Eingabe versucht es neu", async ({ authedPage: page }) => {
    const a = await createRecipe(page, curry);
    const b = await createRecipe(page, pasta);
    await favorite(page, a);
    await plan(page, "dinner", b, 2);

    let failed = false;
    await page.route("**/api/kd/recipes?q=*", async (route) => {
      if (!failed) {
        failed = true;
        await route.fulfill({ status: 500, body: "{}" });
      } else {
        await route.continue();
      }
    });

    await page.goto("/de/kd/recipes");
    await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
    const feld = page.locator("#kd-suche");
    await feld.fill("linsen");
    await expect(page.getByTestId("kd-suchfehler")).toHaveText("Suche geht gerade nicht");
    await expect(page.getByTestId("kd-heute-eintrag")).toHaveCount(1);
    await expect(feld).toBeVisible();
    await expect(page.getByText("Fehler beim Laden")).toHaveCount(0);

    await feld.fill("linsenc");
    await expect(titles(page)).toHaveText(["Linsencurry E2E"]);
    await expect(page.getByTestId("kd-suchfehler")).toHaveCount(0);
  });

  test("Heute und Favoriten laden neu, wenn die Seite wieder sichtbar wird", async ({ authedPage: page }) => {
    const a = await createRecipe(page, curry);
    await page.goto("/de/kd/recipes");
    await expect(page.getByTestId("kd-liste")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("kd-heute")).toHaveCount(0);
    await expect(rows(page)).toHaveCount(0);

    await favorite(page, a);
    await plan(page, "lunch", a, 3);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByTestId("kd-heute-eintrag")).toHaveCount(1);
    await expect(page.getByTestId("kd-heute-eintrag")).toContainText("3 Portionen");
    await expect(rows(page)).toHaveCount(1);
  });

  test("lange Liste: Laufbalken, Pfeil runter und hoch blättern um eine Bildschirmhöhe", async ({ authedPage: page }, testInfo) => {
    for (let i = 1; i <= 25; i++) {
      const id = await createRecipe(page, { ...pasta, title: `Rezept ${String(i).padStart(2, "0")} E2E` });
      await favorite(page, id);
    }
    await page.goto("/de/kd/recipes");
    await expect(rows(page)).toHaveCount(25, { timeout: 15_000 });
    await expect(page.getByTestId("kd-lauf")).toBeVisible();

    const liste = page.getByTestId("kd-liste");
    const hoehe = await liste.evaluate((el) => el.clientHeight);
    expect(await liste.evaluate((el) => el.scrollTop)).toBe(0);

    await page.keyboard.press("ArrowDown");
    await expect.poll(() => liste.evaluate((el) => el.scrollTop)).toBe(hoehe);
    await page.screenshot({ path: testInfo.outputPath("auswahl-gescrollt.png") });
    await page.keyboard.press("ArrowUp");
    await expect.poll(() => liste.evaluate((el) => el.scrollTop)).toBe(0);
    await noVerticalScroll(page);
  });
});

test.describe("Übersicht", () => {
  test("Portionen mit + und −, Mengen rechnen mit, Prise bleibt, Los führt zur Koch-Ansicht mit servings", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, curry);
    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(page.getByTestId("kd-portionen")).toHaveText("4", { timeout: 15_000 });
    await expect(page.getByText("Zutaten bereitstellen")).toBeVisible();
    await expect(page.getByText("Linsencurry E2E")).toBeVisible();
    await expect(page.getByText("40 min")).toBeVisible();
    await expect(page.getByTestId("kd-umfang")).toHaveText("3 Schritte");

    const zeile = (name: string) => page.getByTestId("kd-zeile").filter({ hasText: name });
    await expect(zeile("Rote Linsen")).toContainText("250 g");
    await expect(zeile("Kokosmilch")).toContainText("400 ml");

    await page.getByRole("button", { name: "Eine Portion weniger" }).click();
    await page.getByRole("button", { name: "Eine Portion weniger" }).click();
    await expect(page.getByTestId("kd-portionen")).toHaveText("2");
    await expect(zeile("Rote Linsen")).toContainText("125 g");
    await expect(zeile("Kokosmilch")).toContainText("200 ml");
    await expect(zeile("Currypaste")).toContainText("0,5 EL");
    await expect(zeile("Salz")).toContainText("1 Prise");

    await page.getByRole("button", { name: "Eine Portion mehr" }).click();
    await expect(zeile("Rote Linsen")).toContainText("187,5 g");
    await page.screenshot({ path: testInfo.outputPath("uebersicht.png") });
    await noVerticalScroll(page);

    await page.getByRole("link", { name: "Los" }).click();
    await expect(page).toHaveURL(new RegExp(`/de/kd/recipes/${id}\\?servings=3$`));
    await expect(page.getByTestId("kd-schritt")).toBeVisible({ timeout: 15_000 });
  });

  test("Grenzen: Minus bis 1, Plus bis 12 oder bis zum Startwert", async ({ authedPage: page }) => {
    const id = await createRecipe(page, curry);
    await page.goto(`/de/kd/recipes/${id}/overview?plan=1`);
    await expect(page.getByTestId("kd-portionen")).toHaveText("1", { timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Eine Portion weniger" })).toBeDisabled();
    await page.goto(`/de/kd/recipes/${id}/overview?plan=20`);
    await expect(page.getByTestId("kd-portionen")).toHaveText("20", { timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Eine Portion mehr" })).toBeDisabled();
    await expect(page.getByText("Wochenplan 20 · Rezept 4")).toBeVisible();
  });

  test("Komponenten: nach Teil getrennt, viele Zutaten rollen senkrecht", async ({ authedPage: page }) => {
    const many = {
      title: "Menü E2E",
      servings: 4,
      instructions: [],
      tags: [],
      ingredients: Array.from({ length: 16 }, (_, i) => ({ name: `Zutat${i + 1}`, amount: 1, unit: "g" })),
      components: [
        {
          name: "Vorspeise",
          ingredients: Array.from({ length: 12 }, (_, i) => ({ name: `Zutat${i + 1}`, amount: 1, unit: "g" })),
          instructions: ["Eins.", "Zwei."],
        },
        {
          name: "Hauptgang",
          ingredients: Array.from({ length: 4 }, (_, i) => ({ name: `Zutat${i + 13}`, amount: 1, unit: "g" })),
          instructions: ["Drei."],
        },
      ],
    };
    const id = await createRecipe(page, many);
    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(page.getByTestId("kd-bereit")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Vorspeise")).toBeVisible();
    await expect(page.getByText("Hauptgang")).toBeVisible();
    await expect(page.getByTestId("kd-umfang")).toHaveText("3 Schritte in 2 Teilen");
    // 18 Zeilen (16 Zutaten, 2 Überschriften) passen ohne Rollen.
    await expect(page.getByTestId("kd-lauf")).toHaveCount(0);
    await expect(page.getByTestId("kd-zeile")).toHaveCount(16);

    // Mehr Zutaten, als Platz ist: alle sind da, die Liste rollt senkrecht, der Laufbalken erscheint.
    const huge = { ...many, title: "Riesig E2E", ingredients: Array.from({ length: 30 }, (_, i) => ({ name: `Zutat${i + 1}`, amount: 1, unit: "g" })), components: undefined };
    const id2 = await createRecipe(page, huge);
    await page.goto(`/de/kd/recipes/${id2}/overview`);
    await expect(page.getByTestId("kd-zeile")).toHaveCount(30, { timeout: 15_000 });
    await expect(page.getByTestId("kd-lauf")).toBeVisible();
    await expect(page.getByTestId("kd-rest")).toHaveCount(0);
    const bereit = page.getByTestId("kd-bereit");
    expect(await bereit.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    expect(await bereit.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await bereit.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(page.getByTestId("kd-zeile").last()).toBeInViewport();
    await noVerticalScroll(page);
  });
});
