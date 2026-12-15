import fs from "fs";
import path from "path";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";

// Die Route /api/recipes/import/pdf wird abgefangen (kein R2, keine KI).
// Die Kandidatenbilder sind farbige SVGs unter pub.example, ebenfalls abgefangen.
const CANDIDATES = [1, 2, 3].map((n) => `https://pub.example/recipes/kandidat-${n}.svg`);
const COLORS = ["#d97706", "#65a30d", "#4f46e5"];

function recipe(title: string) {
  return {
    title,
    servings: 2,
    instructions: ["Kochen."],
    ingredients: [{ name: "Ei", amount: 2, unit: "Stk" }],
    imageUrl: CANDIDATES[0],
  };
}

async function openPdfPreview(page: Page, titles: string[]) {
  await page.route("https://pub.example/**", (route) => {
    const n = Number(/kandidat-(\d)/.exec(route.request().url())?.[1] ?? 1);
    return route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="${COLORS[n - 1]}"/></svg>`,
    });
  });
  await page.route("/api/recipes/import/pdf", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        recipes: titles.map(recipe),
        sourceUrl: "https://pub.example/recipes/quelle.pdf",
        imageCandidates: CANDIDATES,
      }),
    }),
  );
  await page.goto("/de/recipes/import?tab=pdf");
  const pdfPath = path.join("/tmp", `test-bildauswahl-${Date.now()}.pdf`);
  fs.writeFileSync(pdfPath, Buffer.from("%PDF-1.4"));
  await page.locator("input[type='file'][accept*='pdf']").setInputFiles(pdfPath);
  fs.unlinkSync(pdfPath);
  await expect(page.getByText(titles[0], { exact: true })).toBeVisible({ timeout: 8_000 });
}

/** Fängt POST /api/recipes ab und merkt sich den Body; legt nichts an. */
function captureRecipePost(page: Page) {
  const bodies: Array<{ imageUrl?: string }> = [];
  page.route("/api/recipes", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    bodies.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "e2e-fake" }) });
  });
  return bodies;
}

function radios(page: Page, cardTitle: string) {
  return page.getByRole("radiogroup", { name: new RegExp(cardTitle) }).getByRole("radio");
}

test.describe("PDF-Import: Bildauswahl auf der Vorschaukarte", () => {
  test("erstes Bild ist vorgewählt, Tippen wechselt, gewähltes Bild wird importiert", async ({ authedPage: page }, testInfo) => {
    const bodies = captureRecipePost(page);
    await openPdfPreview(page, ["Auswahl-Kuchen"]);

    const options = radios(page, "Auswahl-Kuchen");
    await expect(options).toHaveCount(3);
    await expect(options.nth(0)).toHaveAttribute("aria-checked", "true");
    await expect(options.nth(1)).toHaveAttribute("aria-checked", "false");
    await expect(page.getByText("Kein Bild")).toHaveCount(0);

    await options.nth(2).click();
    await expect(options.nth(2)).toHaveAttribute("aria-checked", "true");
    await expect(options.nth(0)).toHaveAttribute("aria-checked", "false");

    await testInfo.attach("karte-desktop", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
    await page.setViewportSize({ width: 375, height: 812 });
    await testInfo.attach("karte-mobil", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });

    await page.getByRole("button", { name: "Importieren", exact: true }).click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0].imageUrl).toBe(CANDIDATES[2]);
  });

  test("ohne Eingriff wird das erste Bild importiert", async ({ authedPage: page }) => {
    const bodies = captureRecipePost(page);
    await openPdfPreview(page, ["Ohne-Wahl"]);
    await page.getByRole("button", { name: "Importieren", exact: true }).click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0].imageUrl).toBe(CANDIDATES[0]);
  });

  test("per Tastatur wählbar", async ({ authedPage: page }) => {
    const bodies = captureRecipePost(page);
    await openPdfPreview(page, ["Tastatur-Kuchen"]);
    const second = radios(page, "Tastatur-Kuchen").nth(1);
    await second.focus();
    await page.keyboard.press("Enter");
    await expect(second).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Importieren", exact: true }).click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0].imageUrl).toBe(CANDIDATES[1]);
  });

  test("zwei Rezepte wählen unabhängig", async ({ authedPage: page }) => {
    const bodies = captureRecipePost(page);
    await openPdfPreview(page, ["Rezept Eins", "Rezept Zwei"]);

    const one = radios(page, "Rezept Eins");
    const two = radios(page, "Rezept Zwei");
    await expect(one.nth(0)).toHaveAttribute("aria-checked", "true");
    await expect(two.nth(0)).toHaveAttribute("aria-checked", "true");

    await two.nth(1).click();
    await expect(two.nth(1)).toHaveAttribute("aria-checked", "true");
    // Die Wahl auf Karte zwei lässt Karte eins in Ruhe.
    await expect(one.nth(0)).toHaveAttribute("aria-checked", "true");
    await expect(one.nth(1)).toHaveAttribute("aria-checked", "false");

    await one.nth(2).click();
    await expect(two.nth(1)).toHaveAttribute("aria-checked", "true");

    // Einzelimport von Rezept zwei speichert dessen eigene Wahl.
    await page.getByRole("button", { name: "Importieren", exact: true }).nth(1).click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0].imageUrl).toBe(CANDIDATES[1]);
  });

  test("„Zusammen importieren“ übernimmt die Wahl des ersten Rezepts", async ({ authedPage: page }) => {
    const bodies = captureRecipePost(page);
    await openPdfPreview(page, ["Meal Eins", "Meal Zwei"]);
    await radios(page, "Meal Zwei").nth(2).click();
    await radios(page, "Meal Eins").nth(1).click();
    await page.getByRole("button", { name: "Zusammen importieren" }).click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0].imageUrl).toBe(CANDIDATES[1]);
  });

  test("ein einzelnes Bild bekommt keine Auswahlleiste", async ({ authedPage: page }) => {
    await page.route("/api/recipes/import/pdf", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ recipes: [recipe("Ein-Bild")], imageCandidates: [CANDIDATES[0]] }),
      }),
    );
    await page.goto("/de/recipes/import?tab=pdf");
    const pdfPath = path.join("/tmp", `test-einbild-${Date.now()}.pdf`);
    fs.writeFileSync(pdfPath, Buffer.from("%PDF-1.4"));
    await page.locator("input[type='file'][accept*='pdf']").setInputFiles(pdfPath);
    fs.unlinkSync(pdfPath);
    await expect(page.getByText("Ein-Bild", { exact: true })).toBeVisible({ timeout: 8_000 });
    await expect(page.getByRole("radiogroup")).toHaveCount(0);
  });
});
