import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

const base = { servings: 4, tags: [], ingredients: [{ name: "Nudeln", amount: 300, unit: "g" }, { name: "Reis", amount: 200, unit: "g" }] };

async function createRecipe(page: Page, data: Record<string, unknown>): Promise<string> {
  const res = await page.request.post("/api/recipes", { data });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

const nummer = (page: Page) => page.getByTestId("kd-nummer");
const knoepfe = (page: Page) => page.getByTestId("kd-timer-knopf");
// So antwortet die Rückweg-Erweiterung des Küchen-Displays (kuechen-display#49).
const vonErweiterung = (page: Page, nachricht: Record<string, unknown>) =>
  page.evaluate((m) => window.postMessage({ quelle: "kd-rueckweg", ...m }, "*"), nachricht);

async function gestellteTimer(page: Page): Promise<unknown[]> {
  return page.evaluate(() => (window as unknown as { __timer: unknown[] }).__timer);
}

type Auftrag = { id: string; name: string; sekunden: number };
const auftraege = async (page: Page) => (await gestellteTimer(page)) as Auftrag[];
const liste = (page: Page, timer: Array<{ id: number; name: string; rest: number; klingelt?: boolean }>) =>
  vonErweiterung(page, {
    art: "timer",
    timer: timer.map((t) => ({
      id: t.id,
      name: t.name,
      rest_s: t.rest * 60,
      dauer_s: t.rest * 60,
      klingelt: t.klingelt ?? false,
      text: `noch ${t.rest} min`,
    })),
  });

/** Rezept öffnen, Aufträge der Seite mitschreiben, Erweiterung "bereit" melden, zu Schritt `n` gehen. */
async function oeffne(page: Page, id: string, n: number) {
  await page.goto(`/de/kd/recipes/${id}`);
  await expect(nummer(page)).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => {
    const w = window as unknown as { __timer: unknown[] };
    w.__timer = [];
    window.addEventListener("message", (e) => {
      if (e.data?.quelle === "kd-seite" && e.data.art === "timer_stellen") w.__timer.push(e.data);
    });
  });
  for (let i = 0; i < 10 && (await nummer(page).textContent()) !== String(n); i++) await page.keyboard.press("ArrowRight");
  await expect(nummer(page)).toHaveText(String(n));
  await vonErweiterung(page, { art: "bereit", timer: true });
}

const SCHRITTE = ["Zwiebeln hacken.", "Die Nudeln 15–20 Minuten kochen, den Reis 1 Stunde quellen lassen.", "Servieren."];

test.describe("Timer aus dem Schritttext (#347, #368)", () => {
  test("Knöpfe erst nach 'bereit', kurzer Name aus dem Satz, Restzeit am Schritt", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { ...base, title: "Tagliatelle mit Trüffelbutter", instructions: SCHRITTE });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    await page.evaluate(() => {
      const w = window as unknown as { __timer: unknown[] };
      w.__timer = [];
      window.addEventListener("message", (e) => {
        if (e.data?.quelle === "kd-seite" && e.data.art === "timer_stellen") w.__timer.push(e.data);
      });
    });

    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("2");
    // Ohne die Erweiterung: keine Knöpfe.
    await expect(page.getByTestId("kd-text")).toContainText("15–20 Minuten");
    await expect(knoepfe(page)).toHaveCount(0);

    await vonErweiterung(page, { art: "bereit", timer: true });
    await expect(knoepfe(page)).toHaveText(["20 min starten", "1 h starten"]);

    await knoepfe(page).first().click();
    // Der Tipp auf den Knopf blättert nicht weiter.
    await expect(nummer(page)).toHaveText("2");
    await expect.poll(async () => (await auftraege(page)).length).toBe(1);
    expect((await auftraege(page))[0]).toMatchObject({ quelle: "kd-seite", art: "timer_stellen", name: "Nudeln", sekunden: 1200 });

    // Bis die Liste den Timer zeigt, ist der Knopf gesperrt, der zweite Knopf bleibt frei.
    await expect(knoepfe(page).first()).toHaveAttribute("aria-disabled", "true");
    await liste(page, [{ id: 11, name: "Nudeln", rest: 20 }]);
    await expect(knoepfe(page).first()).toHaveText("noch 20 min");
    await expect(knoepfe(page).nth(1)).toHaveText("1 h starten");

    // Restzeit bleibt am Schritt, auf dem anderen Schritt ist nichts davon zu sehen.
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("3");
    await expect(knoepfe(page)).toHaveCount(0);
    await page.keyboard.press("ArrowLeft");
    await expect(knoepfe(page).first()).toHaveText("noch 20 min");

    // Der zweite Knopf bekommt die Zutat aus seinem Teilsatz; abgelehnt: Fehler an diesem Knopf.
    await knoepfe(page).nth(1).click();
    await expect.poll(async () => (await auftraege(page)).length).toBe(2);
    const zweiter = (await auftraege(page))[1];
    expect(zweiter.name).toBe("Reis");
    await vonErweiterung(page, { art: "timer_antwort", id: zweiter.id, ok: false, fehler: "Zu viele Timer." });
    await expect(knoepfe(page).nth(1)).toHaveText("Timer ging nicht");
    await expect(knoepfe(page).first()).toHaveText("noch 20 min");
  });

  test("Rezept verlassen und wieder öffnen: Restzeit am richtigen Knopf, in einem anderen Rezept nicht", async ({ authedPage: page }) => {
    const a = await createRecipe(page, { ...base, title: "Rezept A", instructions: SCHRITTE });
    const b = await createRecipe(page, { ...base, title: "Rezept B", instructions: SCHRITTE });
    await oeffne(page, a, 2);
    await knoepfe(page).first().click();
    await expect.poll(async () => (await auftraege(page)).length).toBe(1);
    await liste(page, [{ id: 31, name: "Nudeln", rest: 20 }]);
    await expect(knoepfe(page).first()).toHaveText("noch 20 min");

    // Verlassen (die Seite lädt neu, der Timer läuft in der Bridge weiter), wieder öffnen.
    await page.goto("/de/kd/recipes");
    await oeffne(page, a, 2);
    await liste(page, [{ id: 31, name: "Nudeln", rest: 19 }]);
    await expect(knoepfe(page).first()).toHaveText("noch 19 min");
    await expect(knoepfe(page).nth(1)).toHaveText("1 h starten");

    // Anderes Rezept, gleicher Schritt, gleiche Liste: nichts davon.
    await oeffne(page, b, 2);
    await liste(page, [{ id: 31, name: "Nudeln", rest: 19 }]);
    await expect(knoepfe(page)).toHaveText(["20 min starten", "1 h starten"]);

    // Leere Liste (der Küchen-Dienst ist neu gestartet, die Bridge hat noch nichts geschickt): der Knopf fällt auf
    // "starten", die gemerkte id bleibt, und sobald dieselbe Liste wieder kommt, ist die Restzeit wieder da.
    await oeffne(page, a, 2);
    await liste(page, []);
    await expect(knoepfe(page).first()).toHaveText("20 min starten");
    await liste(page, [{ id: 31, name: "Nudeln", rest: 18 }]);
    await expect(knoepfe(page).first()).toHaveText("noch 18 min");
  });

  test("Tippen und sofort das Rezept verlassen: die id wird auf der nächsten Seite gebunden", async ({ authedPage: page }) => {
    const a = await createRecipe(page, { ...base, title: "Rezept A", instructions: SCHRITTE });
    const b = await createRecipe(page, { ...base, title: "Rezept B", instructions: SCHRITTE });
    await oeffne(page, a, 2);
    await knoepfe(page).first().click();
    await expect.poll(async () => (await auftraege(page)).length).toBe(1);
    // Keine Liste abgewartet: gleich in ein anderes Rezept. Dort kommt die Liste mit dem neuen Timer.
    await oeffne(page, b, 2);
    await liste(page, [{ id: 61, name: "Nudeln", rest: 20 }]);
    await expect(knoepfe(page).first()).toHaveText("20 min starten");
    // Zurück ins erste Rezept: die Restzeit steht am Knopf.
    await oeffne(page, a, 2);
    await liste(page, [{ id: 61, name: "Nudeln", rest: 19 }]);
    await expect(knoepfe(page).first()).toHaveText("noch 19 min");
    await expect(knoepfe(page).nth(1)).toHaveText("1 h starten");
  });

  test("Tippen, Rezept sofort neu öffnen: derselbe Knopf zeigt den laufenden Timer", async ({ authedPage: page }) => {
    const a = await createRecipe(page, { ...base, title: "Rezept A", instructions: SCHRITTE });
    await oeffne(page, a, 2);
    await knoepfe(page).first().click();
    await expect.poll(async () => (await auftraege(page)).length).toBe(1);
    await oeffne(page, a, 2);
    await liste(page, [{ id: 71, name: "Nudeln", rest: 20 }]);
    await expect(knoepfe(page).first()).toHaveText("noch 20 min");
  });

  test("zwei Tipps in einer Sekunde: zweiter Name bekommt eine Zahl", async ({ authedPage: page }) => {
    const id = await createRecipe(page, {
      ...base,
      title: "Caesar Salad",
      instructions: ["Im Ofen 30 Minuten backen, danach 20 Minuten ruhen lassen."],
    });
    await oeffne(page, id, 1);
    await knoepfe(page).first().click();
    await knoepfe(page).nth(1).click();
    await expect.poll(async () => (await auftraege(page)).length).toBe(2);
    expect((await auftraege(page)).map((x) => x.name)).toEqual(["Caesar Salad", "Caesar Salad 2"]);

    // Die Liste kommt in anderer Reihenfolge: jeder Knopf bekommt trotzdem seinen Timer.
    await liste(page, [
      { id: 42, name: "caesar salad 2", rest: 20 },
      { id: 41, name: "Caesar Salad", rest: 30 },
    ]);
    await expect(knoepfe(page)).toHaveText(["noch 30 min", "noch 20 min"]);
  });

  test("ein Timer gleichen Namens, der nicht zum Knopf gehört, wird nicht ersetzt", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { ...base, title: "Nudelauflauf", instructions: ["Die Nudeln 10 Minuten kochen."] });
    await oeffne(page, id, 1);
    await liste(page, [{ id: 5, name: "Nudeln", rest: 3 }]);
    await expect(knoepfe(page)).toHaveText(["10 min starten"]);
    await knoepfe(page).first().click();
    await expect.poll(async () => (await auftraege(page)).length).toBe(1);
    expect((await auftraege(page))[0].name).toBe("Nudeln 2");
    await liste(page, [
      { id: 5, name: "Nudeln", rest: 3 },
      { id: 6, name: "Nudeln 2", rest: 10 },
    ]);
    await expect(knoepfe(page).first()).toHaveText("noch 10 min");
  });

  test("Auftrag einer früheren Seite verfällt von selbst: der Knopf wird ohne Liste wieder frei", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { ...base, title: "Verfall", instructions: ["Die Nudeln 10 Minuten kochen."] });
    // Auftrag von vor 12 s im localStorage (Frist 20 s: genug Luft, falls die Seite langsam öffnet), die Erweiterung hat nie geantwortet (etwa abgelehnt).
    const key = JSON.stringify([id, 0, 1, 600]);
    await page.addInitScript(
      ([k]) => window.localStorage.setItem("kd-timer-offen", JSON.stringify([{ auftrag: "alt", key: k, name: "Nudeln", t: Date.now() - 12_000, vorher: [] }])),
      [key],
    );
    await oeffne(page, id, 1);
    await expect(knoepfe(page).first()).toHaveAttribute("aria-disabled", "true");
    await expect(knoepfe(page).first()).not.toHaveAttribute("aria-disabled", "true", { timeout: 12_000 });
    await expect(knoepfe(page).first()).toHaveText("10 min starten");
  });

  test("localStorage kaputt: kein Absturz", async ({ authedPage: page }) => {
    const id = await createRecipe(page, { ...base, title: "Kaputt", instructions: ["Die Nudeln 10 Minuten kochen."] });
    await page.addInitScript(() => window.localStorage.setItem("kd-timer-ids", "{kaputt"));
    await oeffne(page, id, 1);
    await knoepfe(page).first().click();
    await expect.poll(async () => (await auftraege(page)).length).toBe(1);
    await liste(page, [{ id: 9, name: "Nudeln", rest: 10 }]);
    await expect(knoepfe(page).first()).toHaveText("noch 10 min");
  });
});
