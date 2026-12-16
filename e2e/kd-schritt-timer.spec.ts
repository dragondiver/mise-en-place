import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

const base = { servings: 4, tags: [], ingredients: [{ name: "Reis", amount: 300, unit: "g" }] };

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

test.describe("Timer aus dem Schritttext (#347)", () => {
  test("Knöpfe erst nach 'bereit', Auftrag mit Name und Sekunden, Restzeit am Schritt", async ({ authedPage: page }) => {
    const id = await createRecipe(page, {
      ...base,
      title: "Timer E2E",
      instructions: ["Zwiebeln hacken.", "Im Ofen 15–20 Minuten backen, dann 1 Stunde ruhen.", "Servieren."],
    });
    await page.goto(`/de/kd/recipes/${id}`);
    await expect(nummer(page)).toHaveText("1", { timeout: 15_000 });
    // Aufträge der Seite mitschreiben.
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
    await expect.poll(async () => (await gestellteTimer(page)).length).toBe(1);
    const auftraege = (await gestellteTimer(page)) as { id: string; name: string; sekunden: number }[];
    expect(auftraege).toHaveLength(1);
    expect(auftraege[0]).toMatchObject({ quelle: "kd-seite", art: "timer_stellen", name: "Timer E2E · Schritt 2", sekunden: 1200 });

    await vonErweiterung(page, {
      art: "timer",
      timer: [{ id: "t1", name: "Timer E2E · Schritt 2", rest_s: 1200, dauer_s: 1200, klingelt: false, text: "noch 20 min" }],
    });
    await expect(knoepfe(page).first()).toHaveText("noch 20 min");
    await expect(knoepfe(page).nth(1)).toHaveText("1 h starten");

    // Restzeit bleibt am Schritt, auf dem anderen Schritt ist nichts davon zu sehen.
    await page.keyboard.press("ArrowRight");
    await expect(nummer(page)).toHaveText("3");
    await expect(knoepfe(page)).toHaveCount(0);
    await page.keyboard.press("ArrowLeft");
    await expect(knoepfe(page).first()).toHaveText("noch 20 min");

    // Abgelehnt: Fehler am Knopf des zweiten Timers.
    await knoepfe(page).nth(1).click();
    await expect.poll(async () => (await gestellteTimer(page)).length).toBe(2);
    const zweiter = ((await gestellteTimer(page)) as { id: string; name: string }[])[1];
    expect(zweiter.name).toBe("Timer E2E · Schritt 2 (2)");
    await vonErweiterung(page, { art: "timer_antwort", id: zweiter.id, ok: false, fehler: "Zu viele Timer." });
    await expect(knoepfe(page).nth(1)).toHaveText("Timer ging nicht");
  });
});
