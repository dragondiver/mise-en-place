import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

const SATZ = "Airfryer-Rezept für Lachs, Brokkoli und Pasta";

// Was das Modell liefern würde. Der Aufruf geht im Browser an /api/ai/generate und wird hier abgefangen:
// Der Server selbst hat in E2E keinen gültigen Schlüssel (siehe AGENTS.md), es wird nichts abgerechnet.
const vorschlag = {
  title: "Lachs-Brokkoli-Pasta E2E",
  description: "Aus dem Airfryer.",
  servings: 2,
  prepTime: 10,
  cookTime: 15,
  instructions: ["Brokkoli garen.", "Lachs dazulegen.", "Pasta kochen."],
  ingredients: [
    { name: "Lachsfilet", amount: 300, unit: "g", category: "Fleisch & Fisch" },
    { name: "Brokkoli", amount: 300, unit: "g", category: "Obst & Gemüse" },
    { name: "Penne", amount: 200, unit: "g", category: "Nudeln, Reis & Getreide" },
  ],
  tags: [],
};

/** Fängt den Modellaufruf ab; `release` gibt die Antwort frei, `calls` zählt die Aufrufe samt Body. */
async function mockGenerate(page: Page, answer: { status: number; body: unknown } = { status: 200, body: vorschlag }) {
  const calls: unknown[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/api/ai/generate", async (route) => {
    calls.push(route.request().postDataJSON());
    await gate;
    await route.fulfill({ status: answer.status, contentType: "application/json", body: JSON.stringify(answer.body) });
  });
  return { calls, release };
}

/** Treffer für den Titel im Kochbuch der Familie (die Route, die die Auswahl benutzt). */
async function imKochbuch(page: Page, titel: string): Promise<number> {
  const res = await page.request.get(`/api/kd/recipes?q=${encodeURIComponent(titel)}`);
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { recipes: unknown[] }).recipes.length;
}

async function sucheNach(page: Page, text: string) {
  await page.goto("/de/kd/recipes");
  const feld = page.locator("#kd-suche");
  await expect(feld).toBeVisible({ timeout: 15_000 });
  await feld.fill(text);
}

test.describe("Neues Rezept mit Claude", () => {
  test("Zeile steht unter den Treffern, auch ohne Treffer, und trägt den Satz", async ({ authedPage: page }) => {
    await sucheNach(page, SATZ);
    await expect(page.getByTestId("kd-nichts")).toBeVisible();
    const zeile = page.getByTestId("kd-claude-zeile");
    await expect(zeile).toBeVisible();
    await expect(zeile).toContainText("Neues Rezept mit Claude");
    await expect(zeile).toContainText(`„${SATZ}“`);

    // Ohne Suche keine Zeile.
    await page.locator("#kd-suche").fill("");
    await expect(page.getByTestId("kd-claude-zeile")).toHaveCount(0);

    // Der Mikrofon-Knopf verlangt den ganzen Satz (Vertrag für die Kiosk-Erweiterung).
    await expect(page.locator("[data-kd-diktat]")).toHaveAttribute("data-kd-diktat-satz", "ganz");
  });

  test("auch mit Treffern steht die Zeile am Ende der Liste", async ({ authedPage: page }) => {
    const res = await page.request.post("/api/recipes", {
      data: { title: "Pasta E2E", servings: 2, instructions: ["Kochen."], tags: [], ingredients: [{ name: "Spaghetti", amount: 200, unit: "g" }] },
    });
    expect(res.ok()).toBeTruthy();
    await sucheNach(page, "Pasta");
    await expect(page.getByTestId("kd-rezept")).toHaveCount(1);
    await expect(page.getByTestId("kd-claude-zeile")).toBeVisible();
  });

  test("Warten ohne Bewegung, Vorschlag ansehen, Zurück verwirft: nichts im Kochbuch", async ({ authedPage: page }, testInfo) => {
    const gen = await mockGenerate(page);
    await sucheNach(page, SATZ);
    await page.getByTestId("kd-claude-zeile").click();

    // Warten: links der Satz, rechts ein Satz, keine Animation, kein Kreisel.
    await expect(page.getByTestId("kd-titel")).toContainText(SATZ);
    await expect(page.getByTestId("kd-claude-wartet")).toContainText("Claude schreibt das Rezept");
    await expect(page.getByTestId("kd-claude-marke")).toHaveText("Neues Rezept");
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    await expect(page.getByTestId("kd-behalten")).toHaveCount(0);
    await expect(page.getByTestId("kd-los")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("claude-wartet.png") });

    gen.release();
    await expect(page.getByTestId("kd-titel")).toContainText("Lachs-Brokkoli-Pasta E2E");
    await expect(page.getByTestId("kd-claude-marke")).toHaveText("Vorschlag von Claude");
    await expect(page.getByTestId("kd-zeile")).toHaveCount(3);
    await expect(page.getByTestId("kd-umfang")).toHaveText("3 Schritte");
    await expect(page.getByTestId("kd-claude-herkunft")).toHaveText("Noch nicht im Kochbuch");
    // Der Satz ging als Wunsch an Claude.
    expect(gen.calls).toEqual([{ preferences: SATZ }]);
    await page.screenshot({ path: testInfo.outputPath("claude-vorschlag.png") });

    // Portionen umstellen rechnet die Mengen um.
    await page.getByRole("button", { name: "Eine Portion mehr" }).click();
    await expect(page.getByTestId("kd-portionen")).toHaveText("3");
    await expect(page.getByTestId("kd-zeile").first()).toContainText("450");

    expect(await imKochbuch(page, "Lachs-Brokkoli-Pasta E2E")).toBe(0);
    await page.getByRole("link", { name: "Rezepte" }).click();
    await expect(page).toHaveURL(/\/de\/kd\/recipes$/);
    expect(await imKochbuch(page, "Lachs-Brokkoli-Pasta E2E")).toBe(0);
  });

  test("Behalten speichert einmal als KI-Rezept und bleibt auf der Seite", async ({ authedPage: page }) => {
    const gen = await mockGenerate(page);
    gen.release();
    await sucheNach(page, SATZ);
    await page.getByTestId("kd-claude-zeile").click();
    await expect(page.getByTestId("kd-behalten")).toBeVisible();
    expect(await imKochbuch(page, "Lachs-Brokkoli-Pasta E2E")).toBe(0);

    await page.getByTestId("kd-behalten").click();
    await expect(page.getByTestId("kd-claude-herkunft")).toHaveText("Im Kochbuch gespeichert");
    await expect(page.getByTestId("kd-claude-marke")).toHaveText("Im Kochbuch");
    await expect(page.getByTestId("kd-behalten")).toHaveCount(0);
    expect(await imKochbuch(page, "Lachs-Brokkoli-Pasta E2E")).toBe(1);

    // Zurück nach dem Speichern verwirft nichts mehr.
    await page.getByRole("link", { name: "Rezepte" }).click();
    expect(await imKochbuch(page, "Lachs-Brokkoli-Pasta E2E")).toBe(1);
    const res = await page.request.get(`/api/kd/recipes?q=${encodeURIComponent("Lachs-Brokkoli-Pasta E2E")}`);
    const id = ((await res.json()) as { recipes: { id: string }[] }).recipes[0].id;
    const saved = await (await page.request.get(`/api/recipes/${id}`)).json();
    expect(saved.source).toBe("ai_generated");
    expect(saved.ingredients).toHaveLength(3);
  });

  test("Los speichert und öffnet die Koch-Ansicht mit den gewählten Portionen", async ({ authedPage: page }) => {
    const gen = await mockGenerate(page);
    gen.release();
    await sucheNach(page, SATZ);
    await page.getByTestId("kd-claude-zeile").click();
    await page.getByRole("button", { name: "Eine Portion mehr" }).click();
    await page.getByTestId("kd-los").click();

    await expect(page).toHaveURL(/\/de\/kd\/recipes\/[^/]+\?servings=3$/, { timeout: 15_000 });
    await expect(page.getByTestId("kd-titel")).toContainText("Lachs-Brokkoli-Pasta E2E");
    expect(await imKochbuch(page, "Lachs-Brokkoli-Pasta E2E")).toBe(1);
    // Genau ein Aufruf bei Claude, kein zweiter nach dem Wechsel.
    expect(gen.calls).toHaveLength(1);
  });

  test("Zu viele Anfragen: Hinweis und Nochmal, nichts gespeichert", async ({ authedPage: page }) => {
    const gen = await mockGenerate(page, { status: 429, body: { error: "rate_limited" } });
    gen.release();
    await sucheNach(page, SATZ);
    await page.getByTestId("kd-claude-zeile").click();
    await expect(page.getByTestId("kd-claude-fehler")).toContainText("zu viele Anfragen");
    await expect(page.getByTestId("kd-behalten")).toHaveCount(0);
    expect(await imKochbuch(page, "Lachs-Brokkoli-Pasta E2E")).toBe(0);
  });

  test("ohne Satz kein Aufruf bei Claude", async ({ authedPage: page }) => {
    const gen = await mockGenerate(page);
    gen.release();
    await page.goto("/de/kd/recipes/neu");
    await expect(page.getByText("Es fehlt ein Satz")).toBeVisible({ timeout: 15_000 });
    expect(gen.calls).toHaveLength(0);
  });
});
