/**
 * Knöpfe bei Netzfehler oder kaputter Antwort (#401, #398): kein Spinner und
 * keine Sperre bleibt stehen, Optimistisches wird zurückgenommen, es gibt eine
 * Meldung. Alle Fehler kommen aus page.route(), der Server sieht sie nicht.
 */
import { test, expect } from "./fixtures";
import type { Page, Route } from "@playwright/test";

/** Schreibende Anfragen auf `url` scheitern lassen, Lesen geht durch. */
async function breakWrites(page: Page, url: string | RegExp, how: "abort" | "html" = "abort") {
  await page.route(url, (route: Route) => {
    if (route.request().method() === "GET") return route.continue();
    return how === "abort" ? route.abort() : route.fulfill({ status: 502, contentType: "text/html", body: "<h1>502</h1>" });
  });
}

const message = (page: Page, text: string) => page.getByText(text, { exact: true });

async function createList(page: Page): Promise<string> {
  const today = new Date().toISOString().slice(0, 10);
  const res = await page.request.post("/api/shopping", { data: { name: "Fehlerliste", startDate: today, endDate: today } });
  expect(res.ok()).toBeTruthy();
  const { id } = (await res.json()) as { id: string };
  const added = await page.request.post(`/api/shopping/${id}/items`, {
    data: { ingredientName: "Sellerie", amount: 0.25, unit: "kg" },
  });
  expect(added.ok()).toBeTruthy();
  return id;
}

async function createRecipe(page: Page): Promise<string> {
  const res = await page.request.post("/api/recipes", {
    data: { title: "Fehlersuppe", servings: 2, instructions: ["Kochen."], ingredients: [{ name: "Wasser", amount: 1, unit: "l" }] },
  });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

test.describe("Einkaufsliste", () => {
  test("Generieren: Knopf wird wieder frei", async ({ authedPage: page }) => {
    await breakWrites(page, "**/api/shopping");
    await page.goto("/de/shopping");
    const button = page.getByRole("button", { name: "Aus Kalender generieren" });
    await button.click();
    await expect(message(page, "Fehler beim Speichern")).toBeVisible();
    await expect(button).toBeEnabled();
  });

  test("Zutat hinzufügen, Haken, Liste löschen, Eintrag löschen", async ({ authedPage: page }) => {
    const id = await createList(page);
    await page.goto("/de/shopping");
    await expect(page.getByText("0,25 kg", { exact: false })).toBeVisible();

    await breakWrites(page, "**/api/shopping/*/items*", "html");
    await page.getByRole("button", { name: "Zutat hinzufügen" }).click();
    await page.getByRole("textbox", { name: "Zutat" }).fill("Lauch");
    await page.getByRole("button", { name: "Hinzufügen", exact: true }).click();
    await expect(message(page, "Fehler beim Speichern")).toBeVisible();
    await expect(page.getByRole("button", { name: "Hinzufügen", exact: true })).toBeEnabled();

    // Offline: Auch das Neuladen scheitert, der Haken muss trotzdem zurück.
    await page.unroute("**/api/shopping/*/items*");
    await page.route("**/api/shopping**", (route) => route.abort());
    const box = page.getByRole("checkbox").first();
    await box.click();
    await expect(page.getByRole("alert").filter({ hasText: "Fehler beim Speichern" })).toBeVisible();
    await expect(box).not.toBeChecked();

    // Eintrag löschen: Nach der Frist steht er wieder in der Liste, nicht zugleich durchgestrichen.
    await page.getByRole("checkbox").first().locator("xpath=ancestor::label/following-sibling::button").click();
    await expect(page.getByRole("alert").filter({ hasText: "Löschen fehlgeschlagen" })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Sellerie")).toHaveCount(1);
    await expect(page.getByRole("checkbox")).toHaveCount(1);

    // Liste löschen: Sie kommt zurück.
    await page.getByRole("button", { name: "Löschen", exact: true }).first().click();
    await page.getByRole("button", { name: "Ja", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Löschen fehlgeschlagen" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Fehlerliste" })).toBeVisible();

    await page.unroute("**/api/shopping**");
    await page.request.delete(`/api/shopping?id=${id}`);
  });
});

test.describe("Rezeptseite", () => {
  test("Löschen, Bewerten, Notiz, Favorit", async ({ authedPage: page }) => {
    const id = await createRecipe(page);
    await page.goto(`/de/recipes/${id}`);
    await expect(page.getByRole("heading", { name: "Fehlersuppe" })).toBeVisible();
    await breakWrites(page, `**/api/recipes/${id}**`);

    await page.getByRole("button", { name: "4 Bewertung" }).click();
    await expect(message(page, "Fehler beim Speichern")).toBeVisible();
    await page.getByRole("heading", { name: "Fehlersuppe" }).hover();
    await expect(page.getByText("Noch nicht bewertet", { exact: false })).toBeVisible();

    await page.getByRole("button", { name: "Zu Favoriten hinzufügen" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Fehler beim Speichern" })).toHaveCount(2);

    const note = page.getByRole("textbox");
    await note.fill("Mehr Salz");
    const add = page.getByRole("button", { name: "Notiz hinzufügen" });
    await add.click();
    await expect(page.getByRole("alert").filter({ hasText: "Fehler beim Speichern" })).toHaveCount(3);
    await expect(add).toBeEnabled();
    await expect(note).toHaveValue("Mehr Salz");

    await page.getByRole("button", { name: "Löschen", exact: true }).click();
    await page.getByRole("button", { name: "Löschen", exact: true }).click();
    await expect(message(page, "Löschen fehlgeschlagen: keine Verbindung zum Server.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Löschen", exact: true })).toBeEnabled();
  });
});

test.describe("Einstellungen", () => {
  test("Name, E-Mail und Familienname", async ({ authedPage: page, testEmail }) => {
    await page.goto("/de/settings");
    await breakWrites(page, "**/api/user**");
    await breakWrites(page, "**/api/family");

    await page.getByRole("button", { name: testEmail }).click();
    const input = page.locator('input[type="email"]').first();
    await input.fill("neu@test.example");
    await input.press("Enter");
    await expect(message(page, "Code konnte nicht gesendet werden.")).toBeVisible();
    await expect(input).toBeEnabled();
    await input.press("Escape");

    const family = page.locator("h2", { hasText: "Familie" }).locator("xpath=..");
    await family.getByRole("button").first().click();
    const name = family.getByRole("textbox").first();
    await name.fill("Neuer Name");
    await name.press("Enter");
    await expect(family.getByText("Fehler beim Speichern")).toBeVisible();
    await expect(name).toBeEnabled();
  });

  test("Code bestätigen ohne Verbindung: Feld bleibt bedienbar, Meldung nennt nicht den Code", async ({ authedPage: page, testEmail }) => {
    await page.route("**/api/user/email-change", (route) => route.fulfill({ json: {} }));
    await breakWrites(page, /\/api\/user$/);
    await page.goto("/de/settings");
    await page.getByRole("button", { name: testEmail }).click();
    const input = page.locator('input[type="email"]').first();
    await input.fill("neu@test.example");
    await input.press("Enter");
    const code = page.getByRole("textbox", { name: "6-stelliger Code" });
    await code.fill("123456");
    await expect(message(page, "Fehler beim Speichern")).toBeVisible();
    await expect(code).toBeEnabled();
  });

  test("Einladungen annehmen und zurückziehen", async ({ authedPage: page }) => {
    await page.route("**/api/family/invite/pending", (route) =>
      route.fulfill({ json: [{ id: "p1", familyName: "Muster", inviterName: "Alex", inviterEmail: "a@test.example" }] })
    );
    await page.route("**/api/family/invite/sent", (route) =>
      route.fulfill({ json: [{ id: "s1", inviteeName: null, inviteeEmail: "offen@test.example" }] })
    );
    await breakWrites(page, "**/api/family/invite/respond");
    await breakWrites(page, "**/api/family/invite/s1", "html");
    await page.goto("/de/settings");

    const accept = page.getByRole("button", { name: "Annehmen" });
    await accept.click();
    await expect(page.getByRole("alert").filter({ hasText: "Fehler beim Speichern" })).toBeVisible();
    await expect(accept).toBeEnabled();

    await page.getByRole("button", { name: "Zurückziehen" }).click();
    await page.getByRole("button", { name: "Ja", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Fehler beim Speichern" })).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Zurückziehen" })).toBeEnabled();
    await expect(page.getByText("offen@test.example")).toBeVisible();
  });

  test("Admin: Einladen und Einladung entfernen", async ({ authedPage: page, testEmail }) => {
    // Nur die Oberfläche wird zum Admin: Die Sitzung im Browser und beide Listen sind gestellt.
    await page.route("**/api/auth/session", (route) =>
      route.fulfill({ json: { user: { id: "x", name: "Admin", email: testEmail, role: "admin" }, expires: "2099-01-01T00:00:00.000Z" } })
    );
    await page.route("**/api/admin/users", (route) => route.fulfill({ json: [] }));
    await page.route("**/api/admin/invitations", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json: [{ id: "i1", email: "wartet@test.example", createdAt: "2026-12-01", usedAt: null }] })
        : route.abort()
    );
    await breakWrites(page, "**/api/admin/invitations/i1", "html");
    await page.goto("/de/settings");

    await page.getByPlaceholder("neue@email.de").fill("noch@test.example");
    const invite = page.getByPlaceholder("neue@email.de").locator("xpath=following-sibling::button");
    await invite.click();
    await expect(message(page, "Fehler")).toBeVisible();
    await expect(invite).toBeEnabled();

    await page.getByRole("button", { name: "entfernen", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Löschen fehlgeschlagen" })).toBeVisible();
    await expect(page.getByText("wartet@test.example")).toBeVisible();
  });
});

test("Rezeptauswahl zeigt einen Ladefehler als Fehler", async ({ authedPage: page }) => {
  await page.route("**/api/recipes?search=*", (route) => route.fulfill({ status: 500, json: {} }));
  await page.goto("/de/calendar");
  await page.getByRole("button", { name: /^Abendessen hinzufügen/ }).first().click();
  await expect(page.getByRole("alert").filter({ hasText: "Rezepte konnten nicht geladen werden." })).toBeVisible();
  await expect(page.getByText("Noch keine Rezepte")).toHaveCount(0);
});
