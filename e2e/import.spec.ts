import { test, expect } from "./fixtures";
import path from "path";
import fs from "fs";

test.describe("Import page", () => {
  test("loads with URL tab active by default", async ({ authedPage: page }) => {
    await page.goto("/de/recipes/import");
    await expect(page.getByRole("tab", { name: /url/i }).or(page.locator("button", { hasText: /^URL$/ }))).toBeVisible();
    await expect(page.locator('input[type="url"]')).toBeVisible();
  });

  test("switches to PDF tab via query param", async ({ authedPage: page }) => {
    await page.goto("/de/recipes/import?tab=pdf");
    // PDF dropzone should be visible
    await expect(page.locator("input[type='file'][accept*='pdf']")).toBeAttached();
  });

  test("switches to PDF tab by clicking the tab button", async ({ authedPage: page }) => {
    await page.goto("/de/recipes/import");
    await page.getByRole("button", { name: /^PDF$/ }).click();
    await expect(page.locator("input[type='file'][accept*='pdf']")).toBeAttached();
  });

  test("Zurück link returns to recipe list", async ({ authedPage: page }) => {
    await page.goto("/de/recipes/import");
    await page.getByRole("link", { name: /zurück/i }).click();
    await expect(page).toHaveURL("/de");
  });

  test("shows translated error for a known error code", async ({ authedPage: page }) => {
    await page.route("/api/recipes/import/preview", (route) =>
      route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "site_blocked" }) })
    );
    await page.goto("/de/recipes/import");
    await page.locator('input[type="url"]').fill("https://example.com/rezept");
    await page.getByRole("button", { name: /vorschau laden/i }).click();
    await expect(page.getByText(/blockiert automatischen Zugriff/)).toBeVisible({ timeout: 5_000 });
  });

  test("shows the generic error for an unknown error code", async ({ authedPage: page }) => {
    await page.route("/api/recipes/import/preview", (route) =>
      route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "HTTP 502" }) })
    );
    await page.goto("/de/recipes/import");
    await page.locator('input[type="url"]').fill("https://example.com/rezept");
    await page.getByRole("button", { name: /vorschau laden/i }).click();
    await expect(page.getByText("Seite konnte nicht geladen werden.")).toBeVisible({ timeout: 5_000 });
    await expect(page.getByText("HTTP 502")).toHaveCount(0);
  });

  test("shows no-recipes message when scraper returns empty list", async ({ authedPage: page }) => {
    await page.route("/api/recipes/import/preview", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ recipes: [] }) })
    );
    await page.goto("/de/recipes/import");
    await page.locator('input[type="url"]').fill("https://example.com/leer");
    await page.getByRole("button", { name: /vorschau laden/i }).click();
    await expect(page.getByText(/keine rezepte/i)).toBeVisible({ timeout: 5_000 });
  });

  test("shows recipe card and imports it", async ({ authedPage: page }) => {
    await page.route("/api/recipes/import/preview", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          recipes: [{
            title: "Test-Kuchen",
            description: "Lecker",
            servings: 4,
            prepTime: 20,
            cookTime: 40,
            instructions: ["Backen."],
            ingredients: [{ name: "Mehl", amount: 200, unit: "g" }],
          }],
        }),
      })
    );

    await page.goto("/de/recipes/import");
    await page.locator('input[type="url"]').fill("https://example.com/kuchen");
    await page.getByRole("button", { name: /vorschau laden/i }).click();

    await expect(page.getByText("Test-Kuchen")).toBeVisible({ timeout: 5_000 });
    await expect(page.getByText("1 Zutat · 1 Schritt")).toBeVisible();

    await page.getByRole("button", { name: /importieren/i }).click();
    // Should navigate to recipe detail page
    await expect(page).toHaveURL(/\/de\/recipes\//, { timeout: 8_000 });

    // Cleanup: extract ID from URL
    const url = page.url();
    const id = url.split("/recipes/")[1]?.split("?")[0];
    if (id) await page.request.delete(`/api/recipes/${id}`);
  });

  test("zeigt eine Fehlermeldung statt Platzhalter, wenn Zutaten fehlen", async ({ authedPage: page }) => {
    let posted = false;
    await page.route("/api/recipes", (route) => {
      if (route.request().method() === "POST") posted = true;
      return route.continue();
    });
    await page.route("/api/recipes/import/preview", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          recipes: [{ title: "Leeres Rezept", servings: 2, instructions: ["Kochen."], ingredients: [] }],
        }),
      })
    );

    await page.goto("/de/recipes/import");
    await page.locator('input[type="url"]').fill("https://example.com/leer-zutaten");
    await page.getByRole("button", { name: /vorschau laden/i }).click();
    await expect(page.getByText("Leeres Rezept")).toBeVisible({ timeout: 5_000 });
    await page.getByRole("button", { name: /importieren/i }).click();

    await expect(page.getByText(/keine Zutaten und wurde nicht importiert/i)).toBeVisible();
    await expect(page).toHaveURL(/\/recipes\/import/);
    expect(posted).toBe(false);
  });

  test("imports recipe when AI returns null for optional fields", async ({ authedPage: page }) => {
    await page.route("/api/recipes/import/preview", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          recipes: [{
            title: "Oktopus",
            description: null,
            servings: null,
            prepTime: null,
            cookTime: null,
            instructions: ["Kochen."],
            ingredients: [{ name: "Oktopus", amount: null, unit: null }],
            imageUrl: null,
          }],
        }),
      })
    );

    await page.goto("/de/recipes/import");
    await page.locator('input[type="url"]').fill("https://example.com/oktopus");
    await page.getByRole("button", { name: /vorschau laden/i }).click();
    await expect(page.getByRole("heading", { name: "Oktopus" })).toBeVisible({ timeout: 5_000 });

    await page.getByRole("button", { name: /importieren/i }).click();
    await expect(page).toHaveURL(/\/de\/recipes\//, { timeout: 8_000 });

    const url = page.url();
    const id = url.split("/recipes/")[1]?.split("?")[0];
    if (id) await page.request.delete(`/api/recipes/${id}`);
  });

  test("PDF tab shows dropzone with file input", async ({ authedPage: page }) => {
    await page.goto("/de/recipes/import?tab=pdf");
    // The dropzone area should be visible
    const dropzone = page.locator("[class*='border-dashed']");
    await expect(dropzone).toBeVisible();
  });

  test("PDF upload shows recipe card on success", async ({ authedPage: page }) => {
    await page.route("/api/recipes/import/pdf", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          recipes: [{
            title: "PDF-Rezept",
            instructions: ["Schritt 1."],
            ingredients: [{ name: "Ei", amount: 2 }],
          }],
        }),
      })
    );

    await page.goto("/de/recipes/import?tab=pdf");

    // Create a minimal dummy PDF buffer and upload via file input
    const pdfBytes = Buffer.from("%PDF-1.4 1 0 obj<</Type/Catalog>>endobj");
    const pdfPath = path.join("/tmp", `test-${Date.now()}.pdf`);
    fs.writeFileSync(pdfPath, pdfBytes);

    await page.locator("input[type='file'][accept*='pdf']").setInputFiles(pdfPath);
    fs.unlinkSync(pdfPath);

    await expect(page.getByText("PDF-Rezept")).toBeVisible({ timeout: 8_000 });
  });

  test("PDF upload shows error on failure", async ({ authedPage: page }) => {
    await page.route("/api/recipes/import/pdf", (route) =>
      route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({ error: "pdf_no_text" }),
      })
    );

    await page.goto("/de/recipes/import?tab=pdf");

    const pdfBytes = Buffer.from("%PDF-1.4");
    const pdfPath = path.join("/tmp", `test-empty-${Date.now()}.pdf`);
    fs.writeFileSync(pdfPath, pdfBytes);

    await page.locator("input[type='file'][accept*='pdf']").setInputFiles(pdfPath);
    fs.unlinkSync(pdfPath);

    await expect(page.getByText(/kein text/i)).toBeVisible({ timeout: 8_000 });
  });
});

test.describe("Import entry points", () => {
  test("desktop header has URL import button", async ({ authedPage: page }) => {
    await page.goto("/de");
    // Desktop buttons only visible on md+ — set viewport
    await page.setViewportSize({ width: 1200, height: 800 });
    const importLink = page.getByRole("link", { name: /aus url importieren/i });
    await expect(importLink).toBeVisible();
    await expect(importLink).toHaveAttribute("href", /recipes\/import$/);
  });

  test("desktop header has PDF upload button", async ({ authedPage: page }) => {
    await page.goto("/de");
    await page.setViewportSize({ width: 1200, height: 800 });
    const pdfLink = page.getByRole("link", { name: /pdf hochladen/i });
    await expect(pdfLink).toBeVisible();
    await expect(pdfLink).toHaveAttribute("href", /tab=pdf/);
  });

  test("mobile FAB contains import and PDF options", async ({ authedPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/de");
    // Open FAB — the + button inside the md:hidden container
    await page.locator(".md\\:hidden button").click();
    // Links appear in the FAB menu (inside the same md:hidden container)
    const fab = page.locator(".md\\:hidden");
    await expect(fab.getByRole("link", { name: /aus url importieren/i })).toBeVisible();
    await expect(fab.getByRole("link", { name: /pdf hochladen/i })).toBeVisible();
  });
});
