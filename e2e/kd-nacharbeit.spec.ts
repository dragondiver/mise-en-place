import { test, expect } from "./fixtures";
import type { Locator, Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

const SHOT = process.env.KD_SCREENSHOT_DIR;
const shot = (page: Page, testInfo: { outputPath: (n: string) => string }, name: string) =>
  page.screenshot({ path: SHOT ? `${SHOT}/${name}.png` : testInfo.outputPath(`${name}.png`) });

async function createRecipe(page: Page, data: Record<string, unknown>): Promise<string> {
  const res = await page.request.post("/api/recipes", { data });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}
function berlinToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

const LANGER_TITEL = "Hähnchen mit karamellisierten Zwiebeln & Kardamomreis aus dem Ofen mit Joghurtsauce";
const manyIngredients = [
  { name: "Zucker", amount: 40, unit: "g" },
  { name: "Berbitzen (Siebe)", amount: 25, unit: "g" },
  { name: "kochendes Wasser mit einem Schuss Zitronensaft und etwas Salz", amount: 530, unit: "ml" },
  { name: "Hähnchen, geteilt", amount: 10, unit: "stueck" },
  { name: "Griechischer Joghurt, cremig und kalt gerührt", amount: 100, unit: "g" },
  ...Array.from({ length: 12 }, (_, i) => ({ name: `Zutat${i + 1}`, amount: 1, unit: "g" })),
];
const rich = {
  title: LANGER_TITEL,
  servings: 4,
  prepTime: 30,
  cookTime: 60,
  imageUrl: "https://example.test/bild.jpg",
  instructions: ["Den Zucker mit Wasser erhitzen.", "Hähnchen anbraten.", "Reis kochen."],
  tags: [],
  ingredients: manyIngredients,
};

async function drag(page: Page, target: Locator, dy: number) {
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + Math.min(box.height - 20, 200);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy / 2, { steps: 4 });
  await page.mouse.move(x, y + dy, { steps: 4 });
  await page.mouse.up();
}
const top = (l: Locator) => l.evaluate((el) => el.scrollTop);

test.describe("Zurück zur Übersicht", () => {
  test("Rezept mit 16 Portionen öffnet mit 16; Plus gilt bis 16, Los und Zurück behalten 16", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { ...rich, imageUrl: undefined, title: "Sechzehn E2E", servings: 16 });
    await page.goto(`/de/kd/recipes/${id}/overview`);
    const anzahl = page.getByTestId("kd-portionen");
    await expect(anzahl).toHaveText("16", { timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Eine Portion mehr" })).toBeDisabled();
    await page.getByRole("button", { name: "Eine Portion weniger" }).click();
    await expect(anzahl).toHaveText("15");
    await page.getByRole("button", { name: "Eine Portion mehr" }).click();
    await expect(anzahl).toHaveText("16");

    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(new RegExp(`/de/kd/recipes/${id}\\?servings=16$`));
    await expect(page.getByText("16 Portionen")).toBeVisible({ timeout: 15_000 });
    const resume = await page.evaluate(() => JSON.parse(localStorage.getItem("kd-weiterkochen") ?? "{}"));
    expect(resume.servings).toBe(16);

    await page.keyboard.press("ArrowLeft");
    await expect(page).toHaveURL(/\/overview\?servings=16$/);
    await expect(anzahl).toHaveText("16", { timeout: 15_000 });
  });

  test("aus Schritt 1 zur Übersicht mit denselben Portionen; ArrowRight dort startet", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { ...rich, imageUrl: undefined, title: "Zurück E2E" });
    await page.goto(`/de/kd/recipes/${id}/overview?plan=3&servings=6`);
    await expect(page.getByTestId("kd-portionen")).toHaveText("6", { timeout: 15_000 });
    await expect(page.getByText("Wochenplan 3 · Rezept 4")).toBeVisible();

    // ArrowRight startet wie "Los".
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(new RegExp(`/de/kd/recipes/${id}\\?servings=6&plan=3$`));
    await expect(page.getByTestId("kd-nummer")).toHaveText("1", { timeout: 15_000 });
    await expect(page.getByText("6 Portionen")).toBeVisible();

    // Weiter und zurück im Rezept, dann aus Schritt 1 zur Übersicht (Taste, Tipp links, Wischen).
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("kd-nummer")).toHaveText("2");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("kd-nummer")).toHaveText("1");
    await page.keyboard.press("ArrowLeft");
    await expect(page).toHaveURL(new RegExp(`/overview\\?servings=6&plan=3$`));
    await expect(page.getByTestId("kd-portionen")).toHaveText("6", { timeout: 15_000 });
    await expect(page.getByText("Wochenplan 3 · Rezept 4")).toBeVisible();

    // Der Weiterkochen-Stand ist erhalten: Los öffnet wieder Schritt 1 desselben Rezepts.
    const resume = await page.evaluate(() => localStorage.getItem("kd-weiterkochen"));
    expect(resume).toContain(id);

    // Tipp links im Schrittbereich.
    await page.goto(`/de/kd/recipes/${id}?servings=5`);
    const schritt = page.getByTestId("kd-schritt");
    await expect(page.getByTestId("kd-nummer")).toHaveText("1", { timeout: 15_000 });
    const box = (await schritt.boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await expect(page).toHaveURL(/\/overview\?servings=5$/);

    // Wischen nach rechts.
    await page.goto(`/de/kd/recipes/${id}?servings=2`);
    await expect(page.getByTestId("kd-nummer")).toHaveText("1", { timeout: 15_000 });
    const b2 = (await page.getByTestId("kd-schritt").boundingBox())!;
    const y = b2.y + b2.height / 2;
    await page.mouse.move(b2.x + 200, y);
    await page.mouse.down();
    await page.mouse.move(b2.x + 500, y, { steps: 5 });
    await page.mouse.up();
    await expect(page).toHaveURL(/\/overview\?servings=2$/);
  });

  test("in einem anderen Reiter bleibt zurück im ersten Schritt ohne Wirkung", async ({ authedPage: page }) => {
    const id = await createRecipe(page, {
      title: "Reiter zurück E2E",
      servings: 4,
      tags: [],
      instructions: [],
      ingredients: [{ name: "Reis", amount: 1, unit: "g" }],
      components: [
        { name: "Eins", ingredients: [{ name: "Reis", amount: 1, unit: "g" }], instructions: ["A.", "B."] },
        { name: "Zwei", ingredients: [{ name: "Reis", amount: 1, unit: "g" }], instructions: ["C."] },
      ],
    });
    await page.goto(`/de/kd/recipes/${id}?servings=4`);
    await expect(page.getByRole("tab")).toHaveCount(2, { timeout: 15_000 });
    await page.getByRole("tab", { name: /Zwei/ }).click();
    await page.keyboard.press("ArrowLeft");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveURL(new RegExp(`/de/kd/recipes/${id}\\?servings=4$`));
    await expect(page.getByTestId("kd-text")).toHaveText("C.");
  });
});

test.describe("Scrollen mit dem Finger (Ziehen mit der Maus)", () => {
  test("Auswahl: Ziehen rollt die Liste, löst keinen Klick aus; Mausrad geht weiter", async ({ authedPage: page }) => {
    for (let i = 1; i <= 25; i++) {
      const id = await createRecipe(page, { title: `Rezept ${String(i).padStart(2, "0")} E2E`, servings: 2, instructions: ["x"], tags: [], ingredients: [{ name: "Reis", amount: 1, unit: "g" }] });
      await page.request.post(`/api/recipes/${id}/favorite`);
    }
    await page.goto("/de/kd/recipes");
    const liste = page.getByTestId("kd-liste");
    await expect(page.getByTestId("kd-rezept")).toHaveCount(25, { timeout: 15_000 });
    expect(await top(liste)).toBe(0);

    await drag(page, liste, -300);
    await expect.poll(() => top(liste)).toBeGreaterThan(150);
    await expect(page).toHaveURL(/\/de\/kd\/recipes$/); // kein Klick auf die Zeile unter dem Finger
    // Laufbalken folgt.
    const barTop = await page.getByTestId("kd-lauf").locator("i").evaluate((el) => parseFloat(getComputedStyle(el).top));
    expect(barTop).toBeGreaterThan(0);

    await drag(page, liste, 600);
    await expect.poll(() => top(liste)).toBeLessThan(100);

    const before = await top(liste);
    await liste.hover();
    await page.mouse.wheel(0, 400);
    await expect.poll(() => top(liste)).toBeGreaterThan(before);

    // Ein Zug, der in der Liste beginnt und außerhalb endet, verschluckt keinen späteren Tipp.
    const lb = (await liste.boundingBox())!;
    await page.mouse.move(lb.x + 200, lb.y + 200);
    await page.mouse.down();
    await page.mouse.move(lb.x + 200, lb.y - 40, { steps: 6 });
    await page.mouse.move(lb.x - 20, 20, { steps: 4 }); // links oben, außerhalb der Liste
    await page.mouse.up();
    await page.waitForTimeout(50);
    // Ein Tipp, der nicht mit der Maus beginnt (Tastatur: Enter auf dem Link), kommt durch.
    await page.getByTestId("kd-rezept").first().focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/overview$/);
    await page.goBack();
    await expect(page.getByTestId("kd-rezept")).toHaveCount(25, { timeout: 15_000 });

    // Ein Tipp ohne Zug öffnet weiter die Übersicht.
    await page.getByTestId("kd-rezept").first().click();
    await expect(page).toHaveURL(/\/overview$/);
  });

  test("Übersicht und Koch-Ansicht: Zutatenlisten rollen mit dem Finger", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, rich);
    await page.goto(`/de/kd/recipes/${id}/overview`);
    const bereit = page.getByTestId("kd-bereit");
    await expect(page.getByTestId("kd-zeile")).toHaveCount(17, { timeout: 15_000 });
    // 17 Zeilen passen: erst eine Liste, die rollt (viele Zutaten mit langen Namen).
    const long = await createRecipe(page, { ...rich, title: "Lang E2E", ingredients: [...manyIngredients, ...manyIngredients.map((i) => ({ ...i, name: `${i.name} 2` })), ...manyIngredients.map((i) => ({ ...i, name: `${i.name} 3` }))].slice(0, 50) });
    await page.goto(`/de/kd/recipes/${long}/overview`);
    await expect(page.getByTestId("kd-zeile")).toHaveCount(50, { timeout: 15_000 });
    expect(await bereit.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await drag(page, bereit, -250);
    await expect.poll(() => top(bereit)).toBeGreaterThan(100);
    await expect(page).toHaveURL(/overview$/);
    await shot(page, testInfo, "uebersicht-lang");

    await page.goto(`/de/kd/recipes/${id}?servings=4`);
    const zutaten = page.getByTestId("kd-zutaten");
    await expect(page.getByTestId("kd-nummer")).toHaveText("1", { timeout: 15_000 });
    expect(await zutaten.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await drag(page, zutaten, -200);
    await expect.poll(() => top(zutaten)).toBeGreaterThan(80);
    await expect(page).toHaveURL(/servings=4$/);
    // Schrittwechsel: die Liste springt wieder nach oben.
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("kd-nummer")).toHaveText("2");
    await expect.poll(() => top(zutaten)).toBe(0);
    await shot(page, testInfo, "koch-lang");
  });
});

test.describe("Gestaltung", () => {
  test("Übersicht: Bild hat Höhe, ohne imageUrl kein leerer Block; Titel höchstens zwei Zeilen", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, rich);
    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(page.getByTestId("kd-titel")).toBeVisible({ timeout: 15_000 });
    const bild = (await page.getByTestId("kd-bild").boundingBox())!;
    expect(bild.height).toBeGreaterThan(100);
    expect(bild.width).toBeGreaterThan(300);
    await expectTitleFits(page.getByTestId("kd-titel"));
    await shot(page, testInfo, "uebersicht-titel");

    const ohne = await createRecipe(page, { ...rich, imageUrl: undefined, title: "Ohne Bild E2E" });
    await page.goto(`/de/kd/recipes/${ohne}/overview`);
    await expect(page.getByTestId("kd-titel")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("kd-bild")).toHaveCount(0);
  });

  test("Koch-Ansicht: Titel, Namen umbrechen auf zwei Zeilen, Menge und Name haben Abstand", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, rich);
    await page.goto(`/de/kd/recipes/${id}?servings=4`);
    await expect(page.getByTestId("kd-nummer")).toHaveText("1", { timeout: 15_000 });
    await expectTitleFits(page.getByTestId("kd-titel"));
    await expectNameGaps(page.locator('[data-testid="kd-zutaten"] > div'));
    // Der lange Name bricht um: Zeile höher als eine Einzelzeile, aber nicht abgeschnitten (höchstens zwei Zeilen).
    const lang = page.locator('[data-testid="kd-zutaten"] > div').filter({ hasText: "kochendes Wasser" });
    const h = (await lang.boundingBox())!.height;
    expect(h).toBeGreaterThan(60);
    await shot(page, testInfo, "koch-titel");

    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(page.getByTestId("kd-zeile").first()).toBeVisible({ timeout: 15_000 });
    await expectNameGaps(page.getByTestId("kd-zeile"));
  });

  test("Auswahl: lange Titel, Metazeile einzeilig, Titel bleibt in seiner Spalte", async ({ authedPage: page }, testInfo) => {
    const a = await createRecipe(page, { ...rich, imageUrl: undefined });
    const b = await createRecipe(page, { title: "Coq au Riesling mit Petersilienkartoffeln und Zwiebeln aus dem Ofen", servings: 6, prepTime: 50, cookTime: 60, instructions: ["x"], tags: [], ingredients: [{ name: "Huhn", amount: 1, unit: "stueck" }] });
    for (const id of [a, b]) await page.request.post(`/api/recipes/${id}/favorite`);
    const plan = await page.request.post("/api/calendar", { data: { date: berlinToday(), mealType: "dinner", recipeId: a, servings: 4 } });
    expect(plan.ok()).toBeTruthy();
    await page.evaluate(
      ([k, v]) => localStorage.setItem(k, v),
      ["kd-weiterkochen", JSON.stringify({ recipeId: a, title: LANGER_TITEL, servings: 4, tab: 0, steps: [0], part: "", total: 3, date: berlinToday() })]
    );
    await page.goto("/de/kd/recipes");
    await expect(page.getByTestId("kd-rezept")).toHaveCount(2, { timeout: 15_000 });
    for (const t of await page.locator('[data-testid="kd-weiterkochen"] span, [data-testid="kd-heute-eintrag"] span').all()) {
      if ((await t.evaluate((el) => el.className)).includes("titel")) await expectTitleFits(t);
    }
    for (const row of await page.getByTestId("kd-rezept").all()) {
      const meta = row.locator("small");
      const m = await meta.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, h: el.clientHeight, fs: parseFloat(getComputedStyle(el).fontSize) }));
      expect(m.sw).toBeLessThanOrEqual(m.cw);
      expect(m.h).toBeLessThan(m.fs * 1.6); // eine Zeile
      const rowBox = (await row.boundingBox())!;
      const titel = (await row.locator("b").boundingBox())!;
      expect(titel.x + titel.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 0.5);
    }
    await shot(page, testInfo, "auswahl-titel");
  });
});

/** Höchstens zwei Zeilen und nichts halb sichtbar: entweder passt alles, oder es steht "…" (line-clamp 2). */
async function expectTitleFits(titel: Locator) {
  const m = await titel.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { sh: el.scrollHeight, ch: el.clientHeight, fs: parseFloat(cs.fontSize), clamp: cs.getPropertyValue("-webkit-line-clamp"), lh: parseFloat(cs.lineHeight) };
  });
  expect(m.ch).toBeLessThanOrEqual(Math.ceil(m.fs * 1.2 * 2) + 1);
  if (m.sh > m.ch + 1) expect(m.clamp).toBe("2");
}

/** Zwischen Menge und Name steht mindestens ein sichtbarer Abstand. */
async function expectNameGaps(rows: Locator) {
  const gaps = await rows.evaluateAll((els) =>
    els.map((el) => {
      const b = el.querySelector("b")?.getBoundingClientRect();
      const s = el.querySelector("span")?.getBoundingClientRect();
      return b && s ? s.left - b.right : 99;
    })
  );
  expect(gaps.length).toBeGreaterThan(0);
  for (const g of gaps) expect(g).toBeGreaterThanOrEqual(8);
}

test.describe("Bildschirmtastatur (Fenster 1280 × 484)", () => {
  test.use({ viewport: { width: 1280, height: 484 } });

  test("Auswahl bleibt in voller Breite, Suchfeld 28 px in Bildschirmpixeln, Treffer erreichbar", async ({ authedPage: page }, testInfo) => {
    for (let i = 1; i <= 12; i++) {
      const id = await createRecipe(page, { title: `Tastatur ${String(i).padStart(2, "0")} E2E`, servings: 2, instructions: ["x"], tags: [], ingredients: [{ name: "Reis", amount: 1, unit: "g" }] });
      await page.request.post(`/api/recipes/${id}/favorite`);
    }
    await page.goto("/de/kd/recipes");
    await expect(page.getByTestId("kd-rezept")).toHaveCount(12, { timeout: 15_000 });

    const flaeche = (await page.getByTestId("kd-flaeche").boundingBox())!;
    expect(Math.round(flaeche.width)).toBe(1280);
    expect(Math.round(flaeche.y)).toBe(0);
    expect(Math.round(flaeche.x)).toBe(0);
    expect(Math.round(flaeche.height)).toBe(484);
    const feld = page.locator("#kd-suche");
    expect(await feld.evaluate((el) => getComputedStyle(el).fontSize)).toBe("28px");
    const fb = (await feld.boundingBox())!;
    expect(Math.round(fb.height)).toBe(64); // Skalierung 1: 64 px bleiben 64 px
    const mikro = (await page.locator("[data-kd-diktat]").boundingBox())!;
    expect(Math.round(mikro.width)).toBe(64);

    // Die Liste folgt dem sichtbaren Fenster und rollt; der letzte Treffer ist erreichbar.
    const liste = page.getByTestId("kd-liste");
    const lb = (await liste.boundingBox())!;
    expect(lb.y + lb.height).toBeLessThanOrEqual(484 + 0.5);
    expect(await liste.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await liste.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(page.getByTestId("kd-rezept").last()).toBeInViewport();
    await shot(page, testInfo, "auswahl-tastatur");
  });

  test("Mit Kiosk-Erweiterung fokussiert das Mikrofon das Feld nicht, ein von außen gesetzter Wert sucht trotzdem", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { title: "Diktat E2E", servings: 2, instructions: ["x"], tags: [], ingredients: [{ name: "Reis", amount: 1, unit: "g" }] });
    await page.request.post(`/api/recipes/${id}/favorite`);
    await page.goto("/de/kd/recipes");
    const feld = page.locator("#kd-suche");
    await expect(feld).toBeVisible({ timeout: 15_000 });
    // Die Erweiterung hängt #kuechen-rueckweg direkt unter <html> ein.
    await page.evaluate(() => {
      const el = document.createElement("div");
      el.id = "kuechen-rueckweg";
      document.documentElement.appendChild(el);
    });
    await page.locator("[data-kd-diktat]").click();
    expect(await page.evaluate(() => document.activeElement?.id)).not.toBe("kd-suche");
    await expect(feld).not.toBeFocused();

    // Die Erweiterung schreibt das Diktat per Wert plus input-Ereignis; das Feld hat keinen Fokus.
    await feld.evaluate((el: HTMLInputElement) => {
      el.value = "Diktat";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(page.getByTestId("kd-rezept").locator("b")).toHaveText(["Diktat E2E"]);
    await expect(feld).not.toBeFocused();
  });

  test("Ohne Kiosk-Erweiterung bekommt das Feld den Fokus (Rückfall am Rechner)", async ({ authedPage: page }) => {
    await page.goto("/de/kd/recipes");
    const feld = page.locator("#kd-suche");
    await expect(feld).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("#kuechen-rueckweg")).toHaveCount(0);
    await page.locator("[data-kd-diktat]").click();
    await expect(feld).toBeFocused();
  });
});

test.describe("Feinschliff Zutatenlisten", () => {
  const zutaten = [
    { name: "Zucker", amount: 40, unit: "g" },
    { name: "Hähnchenstücke, geteilt", amount: 10, unit: "stueck" },
    { name: "Zwiebeln", amount: 1.5, unit: "stueck" },
    { name: "Olivenöl", amount: 4, unit: "el" },
    { name: "Rote Zwiebeln, fein gehackt", amount: 2, unit: "el" },
    { name: "Kardamomkapseln im Mörser zerstoßen", amount: 1, unit: "packung" },
    ...Array.from({ length: 14 }, (_, i) => ({ name: `Zutat${i + 1}`, amount: 1, unit: "g" })),
  ];
  const recipe = { title: "Flucht E2E", servings: 4, instructions: ["Zucker schmelzen.", "Fertig."], tags: [], ingredients: zutaten };

  async function widths(rows: Locator) {
    return rows.evaluateAll((els) =>
      els.map((el) => ({ b: el.querySelector("b")!.getBoundingClientRect().width, nameLeft: Math.round(el.querySelector("span")!.getBoundingClientRect().left) }))
    );
  }

  test("Koch-Ansicht: gemeinsame Mengenbreite, Namen in einer Flucht", async ({ authedPage: page }) => {
    const id = await createRecipe(page, recipe);
    await page.goto(`/de/kd/recipes/${id}?servings=4`);
    await expect(page.getByTestId("kd-nummer")).toHaveText("1", { timeout: 15_000 });
    const w = await widths(page.locator('[data-testid="kd-zutaten"] > div'));
    expect(w.length).toBe(20);
    const widest = Math.max(...w.map((x) => x.b));
    for (const x of w) expect(Math.abs(x.b - widest)).toBeLessThan(1.5);
    expect(widest).toBeGreaterThanOrEqual(92);
    expect(new Set(w.map((x) => x.nameLeft)).size).toBe(1);
  });

  test("Übersicht: je Spalte eine Mengenbreite, Namen in einer Flucht", async ({ authedPage: page }) => {
    const id = await createRecipe(page, recipe);
    await page.goto(`/de/kd/recipes/${id}/overview`);
    await expect(page.getByTestId("kd-zeile").first()).toBeVisible({ timeout: 15_000 });
    for (const col of await page.locator('[data-testid="kd-bereit"] > div').all()) {
      const w = await widths(col.locator('[data-testid="kd-zeile"]'));
      if (w.length === 0) continue;
      const widest = Math.max(...w.map((x) => x.b));
      for (const x of w) expect(Math.abs(x.b - widest)).toBeLessThan(1.5);
      expect(widest).toBeGreaterThanOrEqual(104);
      expect(new Set(w.map((x) => x.nameLeft)).size).toBe(1);
    }
  });

  test("Namen brechen an Wortgrenzen, mit Silbentrennung (hyphens auto) und erst zuletzt mitten im Wort", async ({ authedPage: page }) => {
    const id = await createRecipe(page, recipe);
    for (const url of [`/de/kd/recipes/${id}?servings=4`, `/de/kd/recipes/${id}/overview`]) {
      await page.goto(url);
      const zeilen = url.includes("overview") ? page.getByTestId("kd-zeile") : page.locator('[data-testid="kd-zutaten"] > div');
      await expect(zeilen.first()).toBeVisible({ timeout: 15_000 });
      const row = zeilen.filter({ hasText: "Rote Zwiebeln, fein" });
      const css = await zeilen.filter({ hasText: "Hähnchenstücke" }).locator("span").evaluate((el) => ({ h: getComputedStyle(el).hyphens, w: getComputedStyle(el).overflowWrap, lang: el.closest("[lang]")?.getAttribute("lang") }));
      expect(css).toEqual({ h: "auto", w: "break-word", lang: "de" });
      const lines = await row.locator("span").evaluate((span) => {
        // Jedes Wort für sich: belegt es mehr als ein Rechteck, ist es mitten im Wort umgebrochen.
        const node = span.firstChild as Text;
        const words = (node.textContent ?? "").split(/(?<=\s)/);
        let offset = 0;
        return words.map((w) => {
          const r = document.createRange();
          r.setStart(node, offset);
          r.setEnd(node, offset + w.trimEnd().length);
          offset += w.length;
          return { word: w.trim(), rects: r.getClientRects().length };
        });
      });
      for (const l of lines) expect(l.rects, `${url}: ${l.word}`).toBe(1);
    }
  });

  test("Nach dem Ausrichten stimmt \"+ N weitere\" mit den wirklich verborgenen Zeilen überein, auch nach einem Schrittwechsel", async ({ authedPage: page }) => {
    const id = await createRecipe(page, recipe);
    await page.goto(`/de/kd/recipes/${id}?servings=4`);
    await expect(page.getByTestId("kd-nummer")).toHaveText("1", { timeout: 15_000 });
    const check = async () => {
      const liste = page.getByTestId("kd-zutaten");
      const real = await liste.evaluate(
        (el) => (Array.from(el.children) as HTMLElement[]).filter((r) => r.offsetTop + r.offsetHeight > el.scrollTop + el.clientHeight + 1).length
      );
      expect(real).toBeGreaterThan(0);
      await expect(page.getByTestId("kd-rest")).toHaveText(`+ ${real} weitere`);
      await expect(page.getByTestId("kd-rest")).toHaveAttribute("data-more", "true");
    };
    await check();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("kd-nummer")).toHaveText("2");
    await check();
    // Am Ende der Liste ist nichts mehr verborgen: Hinweis und unterer Verlauf gehen aus.
    await page.getByTestId("kd-zutaten").evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(page.getByTestId("kd-rest")).toHaveAttribute("data-more", "false");
    await expect(page.getByTestId("kd-rest")).toHaveText("");
  });

  test("Oben in der Koch-Zutatenliste liegt ein Verlauf, solange oben etwas verborgen ist", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, recipe);
    await page.goto(`/de/kd/recipes/${id}?servings=4`);
    await expect(page.getByTestId("kd-nummer")).toHaveText("1", { timeout: 15_000 });
    const fade = page.getByTestId("kd-fade-oben");
    const liste = page.getByTestId("kd-zutaten");
    await expect(fade).toHaveAttribute("data-an", "false");
    expect(await fade.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
    await drag(page, liste, -200);
    await expect.poll(() => top(liste)).toBeGreaterThan(60);
    await expect(fade).toHaveAttribute("data-an", "true");
    await expect.poll(() => fade.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    await shot(page, testInfo, "koch-zutaten-gerollt");
    await liste.evaluate((el) => (el.scrollTop = 0));
    await expect(fade).toHaveAttribute("data-an", "false");
  });
});
