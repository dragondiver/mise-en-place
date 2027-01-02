import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

const SCREENSHOT_DIR = process.env.KD_SCREENSHOT_DIR;

const LANG =
  "Gut umrühren, das Fleisch darauflegen und in den Reis drücken. Reichlich Pfeffer würzen. Die Berbitzen abgießen und dazugeben. Gebratenen Zwiebeln in die Pfanne geben und mit 1 TL Salz und reichlich Pfeffer würzen. Die Hähnchenstücke anbraten und die angebratenen Zwiebeln bis auf 1mm wegschieben. Den Reis und die Hähnchenstücke anbraten. Das Fett bis auf 1mm wegschieben, den Reis und die angebratenen Zwiebeln 5 Minuten abkühlen lassen.";

// Rund 1200 Zeichen, auch in 24 px zu viel für einen Bildschirm.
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
const text = (page: Page) => page.getByTestId("kd-text");

/** Misst Kasten und Text: nichts abgeschnitten, Unterkante über der Skala. */
async function metrics(page: Page) {
  return page.evaluate(() => {
    const box = document.querySelector<HTMLElement>('[data-testid="kd-text"]')!;
    const skala = document.querySelector<HTMLElement>('[role="progressbar"]')!;
    const range = document.createRange();
    range.selectNodeContents(box);
    const content = range.getBoundingClientRect();
    return {
      scrollHeight: box.scrollHeight,
      clientHeight: box.clientHeight,
      fontSize: parseFloat(getComputedStyle(box).fontSize),
      contentBottom: content.bottom,
      boxBottom: box.getBoundingClientRect().bottom,
      skalaTop: skala.getBoundingClientRect().top,
      text: box.textContent ?? "",
    };
  });
}

async function expectFits(page: Page) {
  const m = await metrics(page);
  expect(m.scrollHeight).toBeLessThanOrEqual(m.clientHeight);
  expect(m.contentBottom).toBeLessThanOrEqual(m.boxBottom + 0.5);
  expect(m.boxBottom).toBeLessThan(m.skalaTop);
  return m;
}

test.describe("langer Schritt", () => {
  test("439 Zeichen ohne Reiter: ganz sichtbar, über der Skala, kleiner als 32 px nur wenn nötig", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, { ...base, title: "Hähnchenreis E2E", instructions: ["Kurz.", LANG] });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("2");
    await expect(text(page)).toHaveText(LANG);
    const m = await expectFits(page);
    expect(m.fontSize).toBeLessThanOrEqual(32);
    expect(m.fontSize).toBeGreaterThanOrEqual(24);
    await expect(page.getByTestId("kd-seite")).toHaveCount(0);
    await page.screenshot({ path: SCREENSHOT_DIR ? `${SCREENSHOT_DIR}/langer-schritt.png` : testInfo.outputPath("langer-schritt.png") });
  });

  test("mit Reitern und zweizeiligem Titel: ganz sichtbar", async ({ authedPage: page }, testInfo) => {
    const id = await createRecipe(page, {
      ...base,
      title: "Ein ziemlich langer Rezepttitel für das Hähnchen mit Reis und Zwiebeln aus der Pfanne E2E",
      instructions: [],
      components: [
        { name: "Reis", ingredients: [{ name: "Reis", amount: 300, unit: "g" }], instructions: ["Reis waschen."] },
        { name: "Hähnchen", ingredients: [{ name: "Hähnchen", amount: 500, unit: "g" }], instructions: ["Anbraten.", LANG] },
      ],
    });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(page.getByRole("tab")).toHaveCount(2, { timeout: 15_000 });
    await page.getByRole("tab", { name: /Hähnchen/ }).click();
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("2");
    await expect(text(page)).toHaveText(LANG);
    const m = await expectFits(page);
    expect(m.fontSize).toBeGreaterThanOrEqual(24);
    await page.screenshot({ path: testInfo.outputPath("langer-schritt-reiter.png") });
  });

  test("kurze Schritte behalten ihre Größe", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { ...base, title: "Kurz E2E", instructions: ["Reis kochen."] });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(text(page)).toHaveText("Reis kochen.", { timeout: 15_000 });
    expect((await metrics(page)).fontSize).toBe(46);
  });

  test("sehr langer Text: nichts still abgeschnitten, Seiten mit …, Nummer bleibt, erst danach der nächste Schritt", async ({ authedPage: page }, testInfo) => {
    expect(SEHR_LANG.length).toBeGreaterThan(1150);
    const id = await createRecipe(page, { ...base, title: "Sehr lang E2E", instructions: [SEHR_LANG, "Zweiter Schritt."] });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await expect(page.getByTestId("kd-seite")).toBeVisible();
    const total = Number((await page.getByTestId("kd-seite").textContent())!.match(/1\/(\d+)/)![1]);
    expect(total).toBeGreaterThan(1);
    // The words beside Camille begin at x = 906 (kuechen-display, pi/kiosk-rueckweg/camille.js).
    const mark = (await page.getByTestId("kd-seite").boundingBox())!;
    expect(mark.x + mark.width).toBeLessThanOrEqual(900);

    const collected: string[] = [];
    for (let p = 1; p <= total; p++) {
      await expect(page.getByTestId("kd-seite")).toContainText(`${p}/${total}`);
      const m = await expectFits(page);
      expect(m.fontSize).toBe(24);
      if (p < total) expect(m.text.endsWith("…")).toBe(true);
      else expect(m.text.endsWith("…")).toBe(false);
      if (p > 1) expect(m.text.startsWith("… ")).toBe(true);
      collected.push(m.text);
      await expect(nummer(page)).toHaveText("1");
      if (p === 1) await page.screenshot({ path: testInfo.outputPath("sehr-langer-schritt.png") });
      await page.keyboard.press("ArrowRight");
    }
    // Nach der letzten Seite kommt der nächste Schritt.
    await expect(nummer(page)).toHaveText("2");
    await expect(page.getByTestId("kd-seite")).toHaveCount(0);

    // Kein Wort geht verloren.
    const words = collected.flatMap((t) => t.split(" ").filter((w) => w !== "…"));
    expect(words.join(" ")).toBe(SEHR_LANG);

    // Zurück in den geteilten Schritt: er zeigt seine letzte Seite, ArrowLeft geht dann seitenweise zurück.
    await page.keyboard.press("ArrowLeft");
    await expect(nummer(page)).toHaveText("1");
    await expect(page.getByTestId("kd-seite")).toContainText(`${total}/${total}`);
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("kd-seite")).toContainText(`${total - 1}/${total}`);
    await expect(nummer(page)).toHaveText("1");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("kd-seite")).toContainText(`${total}/${total}`);
  });

  test("split last step: the last page has no 'weiter', and mark and button do not touch", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { ...base, title: "Letzter lang E2E", instructions: [SEHR_LANG] });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    const mark = page.getByTestId("kd-seite");
    await expect(mark).toContainText("weiter");
    const total = Number((await mark.textContent())!.match(/1\/(\d+)/)![1]);
    for (let p = 2; p <= total; p++) {
      await page.keyboard.press("ArrowRight");
      await expect(mark).toContainText(`${p}/${total}`);
    }
    await expect(mark).toHaveText(`${total}/${total}`);
    const left = (await mark.boundingBox())!;
    const button = (await page.getByTestId("kd-fertig").boundingBox())!;
    expect(left.x + left.width).toBeLessThan(button.x);
    expect(button.x + button.width).toBeLessThanOrEqual(1060);
  });

  test("ein Tastendruck direkt nach dem Erscheinen der Schrittnummer kommt an (#243)", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { ...base, title: "Taste E2E", instructions: ["Eins.", "Zwei.", "Drei."] });
    for (let i = 0; i < 5; i++) {
      // Sonst öffnet das Weiterkochen den gemerkten Schritt.
      await page.evaluate(() => localStorage.clear()).catch(() => {});
      await page.goto(`/de/kd/recipes/${id}`);
      await nummer(page).waitFor({ timeout: 15_000 });
      // Zwei Tasten ohne Pause: gehen beide durch, steht Schritt 3 da; ging die erste verloren, Schritt 2.
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await expect(nummer(page)).toHaveText("3");
    }
  });

  test("Reiterwechsel setzt die Seite eines geteilten Schritts auf 1 zurück", async ({ authedPage: page }) => {
    const id = await createRecipe(page, {
      ...base,
      title: "Reiter lang E2E",
      instructions: [],
      components: [
        { name: "Erst", ingredients: [{ name: "Reis", amount: 300, unit: "g" }], instructions: [SEHR_LANG, "Zweiter."] },
        { name: "Dann", ingredients: [{ name: "Fleisch", amount: 500, unit: "g" }], instructions: ["Kurz."] },
      ],
    });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(page.getByTestId("kd-seite")).toContainText("1/", { timeout: 15_000 });
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("kd-seite")).toContainText("2/");
    await page.getByRole("tab", { name: /Dann/ }).click();
    await expect(text(page)).toHaveText("Kurz.");
    await page.getByRole("tab", { name: /Erst/ }).click();
    await expect(nummer(page)).toHaveText("1");
    await expect(page.getByTestId("kd-seite")).toContainText("1/");
    expect((await metrics(page)).text.startsWith("Satz 1:")).toBe(true);
  });
});
