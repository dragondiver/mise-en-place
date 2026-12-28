/**
 * Knöpfe bei Netzfehler oder kaputter Antwort (#401, #398, #410): kein Spinner und
 * keine Sperre bleibt stehen, Optimistisches wird zurückgenommen, es gibt eine
 * Meldung. Alle Fehler kommen aus page.route(), der Server sieht sie nicht.
 */
import { test, expect } from "./fixtures";
import type { Page, Route } from "@playwright/test";

/** Schreibende Anfragen auf `url` scheitern lassen, Lesen geht durch. */
async function breakWrites(page: Page, url: string | RegExp, how: How = "abort") {
  await page.route(url, (route: Route) => {
    if (route.request().method() === "GET") return route.continue();
    if (how === "portal") return portal(route);
    return how === "abort" ? route.abort() : route.fulfill({ status: 502, contentType: "text/html", body: "<h1>502</h1>" });
  });
}

/** "portal": a 200 that is not JSON, as a captive portal sends it. */
type How = "abort" | "html" | "portal";
const portal = (route: Route) => route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Login</h1>" });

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

    // The name only appears once /api/family has answered. Until then the first button and
    // textbox of this section belong to the invite form (#415).
    const family = page.locator("h2", { hasText: "Familie" }).locator("xpath=..");
    const oldName = `E2E Familie ${testEmail.split("@")[0]}`;
    await family.getByRole("button", { name: oldName }).click();
    const name = family.locator("input:not([type])");
    await expect(name).toHaveValue(oldName);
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

const soup = { title: "Netzsuppe", instructions: ["Kochen."], ingredients: [{ name: "Wasser", amount: 1, unit: "l" }] };

const pdf = { name: "rezept.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") };

test.describe("Import (#410)", () => {
  const loadFailed = "Seite konnte nicht geladen werden.";

  for (const [how, handler] of [["Netzfehler", (r: Route) => r.abort()], ["200 ohne JSON", portal]] as const) {
    test(`URL-Vorschau, ${how}`, async ({ authedPage: page }) => {
      await page.route("**/api/recipes/import/preview", handler);
      await page.goto("/de/recipes/import");
      const url = page.locator('input[type="url"]');
      await url.fill("https://example.com/x");
      await page.getByRole("button", { name: "Vorschau laden" }).click();
      await expect(message(page, loadFailed)).toBeVisible();
      await expect(page.getByRole("button", { name: "Vorschau laden" })).toBeEnabled();
      await expect(url).toHaveValue("https://example.com/x");
    });

    test(`PDF, ${how}`, async ({ authedPage: page }) => {
      await page.route("**/api/recipes/import/pdf", handler);
      await page.goto("/de/recipes/import?tab=pdf");
      await page.locator("input[type='file']").setInputFiles(pdf);
      await expect(message(page, loadFailed)).toBeVisible();
      await expect(page.getByText("PDF wird verarbeitet…")).toHaveCount(0);
    });

    test(`Text, ${how}`, async ({ authedPage: page }) => {
      await page.route("**/api/recipes/import/text", handler);
      await page.goto("/de/recipes/import?tab=text");
      const text = "Zwei Eier und etwas Mehl verrühren und backen.";
      await page.getByRole("textbox").fill(text);
      await page.getByRole("button", { name: "Rezept erkennen" }).click();
      await expect(message(page, loadFailed)).toBeVisible();
      await expect(page.getByRole("button", { name: "Rezept erkennen" })).toBeEnabled();
      await expect(page.getByRole("textbox")).toHaveValue(text);
    });

    test(`Importieren, Menü und Übersetzen, ${how}`, async ({ authedPage: page }) => {
      await page.route("**/api/recipes/import/preview", (route) =>
        route.fulfill({ json: { recipes: [soup, { ...soup, title: "Netzbrot" }] } })
      );
      await page.route("**/api/recipes/import/translate", handler);
      await page.route("**/api/recipes", handler);
      await page.goto("/de/recipes/import");
      await page.locator('input[type="url"]').fill("https://example.com/x");
      await page.getByRole("button", { name: "Vorschau laden" }).click();

      const single = page.getByRole("button", { name: "Importieren (Netzsuppe)" });
      await single.click();
      await expect(message(page, "Importieren fehlgeschlagen.")).toBeVisible();
      await expect(single).toBeEnabled();

      const translate = page.getByRole("button", { name: "🌐 Übersetzen (Netzsuppe)" });
      await translate.click();
      await expect(message(page, "Übersetzung fehlgeschlagen")).toBeVisible();
      await expect(translate).toBeEnabled();

      const menu = page.getByRole("button", { name: "Zusammen importieren" });
      await menu.click();
      await expect(message(page, "Importieren fehlgeschlagen.")).toBeVisible();
      await expect(menu).toBeEnabled();
    });
  }
});

test.describe("Kalender (#410)", () => {
  for (const how of ["abort", "portal"] as const) test(`Hinzufügen über die Auswahl und über den Link, Entfernen (${how})`, async ({ authedPage: page }) => {
    const id = await createRecipe(page);
    const today = new Date().toLocaleDateString("sv-SE");
    const meal = await page.request.post("/api/calendar", { data: { date: today, mealType: "lunch", recipeId: id } });
    expect(meal.ok()).toBeTruthy();
    await breakWrites(page, "**/api/calendar**", how);
    let loads = 0;
    page.on("request", (r) => {
      if (r.method() === "GET" && new URL(r.url()).pathname === "/api/calendar") loads++;
    });
    const alert = (text: string) => page.getByRole("alert").filter({ hasText: text });

    await page.goto("/de/calendar");
    const remove = page.getByRole("button", { name: "Fehlersuppe entfernen" }).first();
    await expect(remove).toBeVisible();
    const before = loads;
    await remove.click();
    await expect(alert("Löschen fehlgeschlagen")).toBeVisible();
    await expect(remove).toBeVisible();
    // A reload would empty the calendar when offline.
    await page.waitForTimeout(500);
    expect(loads).toBe(before);

    await page.getByRole("button", { name: /^Abendessen hinzufügen/ }).first().click();
    const search = page.getByRole("textbox", { name: "Rezepte suchen" });
    // The message of the failed removal does not show up in the picker.
    await expect(search).toBeVisible();
    await expect(alert("Löschen fehlgeschlagen")).toHaveCount(0);
    await search.fill("Fehler");
    await page.getByRole("button", { name: "Fehlersuppe", exact: true }).click();
    await expect(alert("Fehler beim Speichern")).toBeVisible();
    await expect(search).toHaveValue("Fehler");

    await page.goto(`/de/calendar?addRecipe=${id}`);
    await expect(page.getByText("Tippe auf ein Feld", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: /^Abendessen hinzufügen/ }).first().click();
    await expect(alert("Fehler beim Speichern")).toBeVisible();
    await expect(page.getByText("Tippe auf ein Feld", { exact: false })).toBeVisible();
  });
});

test.describe("Einstellungen und Startseite (#410)", () => {
  for (const how of ["abort", "portal"] as const) test(`Warengruppen: Reihenfolge geht zurück (${how})`, async ({ authedPage: page }) => {
    await page.route("**/api/categories", (route) => route.fulfill({ json: ["Obst", "Gemüse"] }));
    await breakWrites(page, "**/api/family", how);
    await page.goto("/de/settings");
    const down = page.getByRole("button", { name: /nach unten/ }).first();
    const list = down.locator("xpath=ancestor::ul");
    await expect(list.getByRole("listitem")).toHaveText(["Obst", "Gemüse"]);
    await down.click();
    await expect(message(page, "Fehler beim Speichern")).toBeVisible();
    await expect(list.getByRole("listitem")).toHaveText(["Obst", "Gemüse"]);
    await expect(message(page, "Laden...")).toHaveCount(0);
  });

  for (const how of ["abort", "html", "portal"] as const) {
    test(`Standard-Einkäufe behalten die Eingabe (${how})`, async ({ authedPage: page }) => {
      const put = await page.request.put("/api/family", { data: { shoppingStandards: ["Brot"] } });
      expect(put.ok()).toBeTruthy();
      await breakWrites(page, "**/api/family", how);
      await page.goto("/de/settings");
      const input = page.getByPlaceholder("Hinzufügen");
      await input.fill("Butter");
      await input.press("Enter");
      await expect(message(page, "Fehler beim Speichern")).toBeVisible();
      await expect(input).toHaveValue("Butter");
      await expect(input.locator("xpath=following-sibling::button")).toBeEnabled();

      await page.getByRole("button", { name: "Brot", exact: true }).click();
      const edit = page.locator("input:focus");
      await edit.fill("Brötchen");
      await edit.press("Enter");
      await expect(message(page, "Fehler beim Speichern")).toBeVisible();
      await expect(page.locator("input:focus")).toHaveValue("Brötchen");

      // Cancel without a keyboard: no further save, the old name stays.
      let puts = 0;
      page.on("request", (r) => {
        if (r.method() === "PUT") puts++;
      });
      await page.getByRole("button", { name: "Abbrechen" }).click();
      await expect(page.getByRole("button", { name: "Brot", exact: true })).toBeVisible();
      await expect(message(page, "Fehler beim Speichern")).toHaveCount(0);
      expect(puts).toBe(0);
    });
  }

  for (const [how, handler] of [["Netzfehler", (r: Route) => r.abort()], ["200 ohne JSON", portal]] as const) {
    test(`Admin-Listen laden nicht: ${how}`, async ({ authedPage: page, testEmail }) => {
      await page.route("**/api/auth/session", (route) =>
        route.fulfill({ json: { user: { id: "x", name: "Admin", email: testEmail, role: "admin" }, expires: "2099-01-01T00:00:00.000Z" } })
      );
      await page.route("**/api/admin/*", handler);
      await page.goto("/de/settings");
      await expect(page.getByRole("alert").filter({ hasText: "Fehler beim Laden" })).toBeVisible();
    });
  }

  for (const how of ["abort", "html", "portal"] as const) {
    test(`Favorit auf der Startseite (${how})`, async ({ authedPage: page }) => {
      const id = await createRecipe(page);
      await breakWrites(page, "**/api/recipes/*/favorite", how);
      await page.goto("/de");
      const star = page.getByRole("button", { name: "Zu Favoriten hinzufügen" }).first();
      await star.click();
      await expect(page.getByRole("alert").filter({ hasText: "Fehler beim Speichern" })).toBeVisible();
      await expect(star).toBeVisible();
      await page.request.delete(`/api/recipes/${id}`);
    });
  }
});

test.describe("Anmeldung (#410)", () => {
  for (const [how, fail] of [["Netzfehler", (r: Route) => r.abort()], ["200 ohne JSON", portal]] as const) {
    test(`Code anfordern und erneut senden, ${how}`, async ({ page }) => {
      await page.route("**/api/auth/send-code", fail);
      await page.goto("/de/login");
      const email = page.getByRole("textbox", { name: "Email" });
      await email.fill("netz@test.example");
      const send = page.getByRole("button", { name: "Code anfordern" });
      await send.click();
      await expect(message(page, "Code konnte nicht gesendet werden. Bitte erneut versuchen.")).toBeVisible();
      await expect(send).toBeEnabled();
      await expect(email).toHaveValue("netz@test.example");

      await page.unroute("**/api/auth/send-code");
      await page.route("**/api/auth/send-code", (route) => route.fulfill({ json: {} }));
      await send.click();
      const resend = page.getByRole("button", { name: "Code erneut senden" });
      await expect(resend).toBeVisible();
      await page.unroute("**/api/auth/send-code");
      await page.route("**/api/auth/send-code", fail);
      await resend.click();
      await expect(message(page, "Code konnte nicht gesendet werden.")).toBeVisible();
      await expect(resend).toBeEnabled();
    });
  }

  for (const broken of ["**/api/auth/providers", "**/api/auth/csrf", "**/api/auth/callback/email-otp**"]) {
    test(`Code prüfen ohne Verbindung (${broken})`, async ({ page }) => {
      await page.route("**/api/auth/send-code", (route) => route.fulfill({ json: {} }));
      await page.goto("/de/login");
      await page.getByRole("textbox", { name: "Email" }).fill("netz@test.example");
      await page.getByRole("button", { name: "Code anfordern" }).click();
      const code = page.getByRole("textbox", { name: "6-stelliger Code" });
      await page.route(broken, (route) => route.abort());
      await code.fill("123456");
      await expect(message(page, "Anmelden hat nicht geklappt. Bitte erneut versuchen.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Anmelden", exact: true })).toBeEnabled();
      await expect(code).toHaveValue("123456");
    });
  }
});

test.describe("Importseite: Meldungen und PDF (#410)", () => {
  const many = (title: string) => ({
    title,
    instructions: ["Kochen."],
    ingredients: Array.from({ length: 14 }, (_, i) => ({ name: `Zutat ${i + 1}`, amount: 1, unit: "g" })),
  });

  test("Meldung steht bei 390 px im Bild, beim Import und beim Menü", async ({ authedPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route("**/api/recipes/import/preview", (route) =>
      route.fulfill({ json: { recipes: [many("Eintopf"), many("Auflauf")] } })
    );
    await page.route("**/api/recipes", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
    await page.goto("/de/recipes/import");
    await page.locator('input[type="url"]').fill("https://example.com/viel");
    await page.getByRole("button", { name: "Vorschau laden" }).click();
    const error = message(page, "Importieren fehlgeschlagen.");

    await page.getByRole("button", { name: "Zusammen importieren" }).click();
    await expect(error).toBeInViewport({ ratio: 1 });

    await page.getByRole("button", { name: "Importieren (Auflauf)" }).click();
    await expect(error).toBeInViewport({ ratio: 1 });
    await expect(error).toHaveCount(1);
    // Above the fixed bottom navigation.
    const box = (await error.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(844 - 64);
  });

  test("dieselbe PDF lässt sich nach einem Fehler noch einmal wählen", async ({ authedPage: page }) => {
    let uploads = 0;
    await page.route("**/api/recipes/import/pdf", (route) => {
      uploads++;
      return route.abort();
    });
    await page.goto("/de/recipes/import?tab=pdf");
    for (const expected of [1, 2]) {
      const chooser = page.waitForEvent("filechooser");
      await page.getByText("rezept.pdf").or(page.getByText("PDF-Datei auswählen")).click();
      await (await chooser).setFiles(pdf);
      await expect.poll(() => uploads).toBe(expected);
      // A real file dialog fires no change for the same file unless the field was emptied;
      // setFiles fires it either way, so the value is what tells.
      await expect(page.locator("input[type='file']")).toHaveValue("");
    }
  });
});
