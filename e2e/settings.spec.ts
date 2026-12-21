import { test, expect } from "./fixtures";
import { request as playwrightRequest } from "@playwright/test";

test.describe("Settings", () => {
  test("shows profile section with email", async ({ authedPage: page, testEmail }) => {
    await page.goto("/de/settings");
    const profileSection = page.locator("div").filter({ has: page.getByRole("heading", { name: /profil/i }) }).first();
    await expect(profileSection.getByRole("button", { name: testEmail })).toBeVisible();
  });

  test("shows family section", async ({ authedPage: page }) => {
    await page.goto("/de/settings");
    await expect(page.getByRole("heading", { name: /familie/i })).toBeVisible();
  });

  test("invite form is present", async ({ authedPage: page }) => {
    await page.goto("/de/settings");
    await expect(page.locator('input[placeholder="E-Mail-Adresse"]')).toBeVisible();
    await expect(page.getByRole("button", { name: /einladen/i })).toBeVisible();
  });

  test("invite with own email shows the translated error code (de, en)", async ({ authedPage: page, testEmail }) => {
    for (const [locale, placeholder, button, text] of [
      ["de", "E-Mail-Adresse", /einladen/i, "Du kannst dich nicht selbst einladen."],
      ["en", "Email address", /invite/i, "You cannot invite yourself."],
    ] as const) {
      await page.goto(`/${locale}/settings`);
      await page.locator(`input[placeholder="${placeholder}"]`).fill(testEmail);
      await page.getByRole("button", { name: button }).click();
      await expect(page.getByText(text)).toBeVisible({ timeout: 8_000 });
    }
  });

  test("invite with unknown email shows success", async ({ authedPage: page }) => {
    await page.goto("/de/settings");
    const unique = `notexist-${Date.now()}@test.example`;
    await page.locator('input[placeholder="E-Mail-Adresse"]').fill(unique);
    await page.getByRole("button", { name: /einladen/i }).click();
    await expect(page.getByText(/einladung gesendet/i)).toBeVisible({ timeout: 8_000 });

    // Verify invitation was actually created
    const res = await page.request.get("/api/family/invite/sent");
    const sent = await res.json() as Array<{ inviteeEmail: string | null }>;
    expect(sent.some((i) => i.inviteeEmail === unique)).toBe(true);
  });

  test("can remove a family member", async ({ authedPage: page }) => {
    const secondEmail = `e2e-remove-target-${Date.now()}@test.example`;
    const headers = { "Content-Type": "application/json" };

    // Own request context: signing in via page.request would replace the page's session cookie
    const secondCtx = await playwrightRequest.newContext({ baseURL: test.info().project.use.baseURL });
    try {
      await secondCtx.get(`/api/auth/test-signin?email=${encodeURIComponent(secondEmail)}`);
      await page.request.post("/api/family/invite", { data: { email: secondEmail }, headers });
      const sent = (await (await page.request.get("/api/family/invite/sent")).json()) as Array<{
        id: string;
        inviteeEmail: string | null;
      }>;
      const inv = sent.find((i) => i.inviteeEmail === secondEmail);
      expect(inv).toBeTruthy();
      const accepted = await secondCtx.post("/api/family/invite/respond", {
        data: { invitationId: inv!.id, action: "accept" },
        headers,
      });
      expect(accepted.ok()).toBe(true);
    } finally {
      await secondCtx.dispose();
    }

    try {
      await page.goto("/de/settings");
      await expect(page.getByText(secondEmail, { exact: true })).toBeVisible();

      // Remove the second member via the confirm prompt
      await page.getByRole("button", { name: "Entfernen", exact: true }).first().click();
      await expect(page.getByText("Entfernen?", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Ja", exact: true }).click();

      // The member itself is gone, not just the button
      await expect(page.getByText(secondEmail, { exact: true })).toHaveCount(0, { timeout: 5_000 });
    } finally {
      await page.request.delete(`/api/auth/test-cleanup?email=${encodeURIComponent(secondEmail)}`);
    }
  });
  test("a failed removal shows an error and keeps the member in the list", async ({ authedPage: page }) => {
    const secondEmail = `e2e-remove-target-${Date.now()}@test.example`;
    const headers = { "Content-Type": "application/json" };

    const secondCtx = await playwrightRequest.newContext({ baseURL: test.info().project.use.baseURL });
    try {
      await secondCtx.get(`/api/auth/test-signin?email=${encodeURIComponent(secondEmail)}`);
      await page.request.post("/api/family/invite", { data: { email: secondEmail }, headers });
      const sent = (await (await page.request.get("/api/family/invite/sent")).json()) as Array<{
        id: string;
        inviteeEmail: string | null;
      }>;
      const inv = sent.find((i) => i.inviteeEmail === secondEmail);
      expect(inv).toBeTruthy();
      await secondCtx.post("/api/family/invite/respond", { data: { invitationId: inv!.id, action: "accept" }, headers });
    } finally {
      await secondCtx.dispose();
    }

    try {
      await page.route("**/api/family/members/*", (route) =>
        route.request().method() === "DELETE" ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.continue(),
      );
      await page.goto("/de/settings");
      await expect(page.getByText(secondEmail, { exact: true })).toBeVisible();

      await page.getByRole("button", { name: "Entfernen", exact: true }).first().click();
      await page.getByRole("button", { name: "Ja", exact: true }).click();

      await expect(page.getByRole("alert").filter({ hasText: "Entfernen fehlgeschlagen" })).toBeVisible();
      await expect(page.getByText(secondEmail, { exact: true })).toBeVisible();
    } finally {
      await page.request.delete(`/api/auth/test-cleanup?email=${encodeURIComponent(secondEmail)}`);
    }
  });

  test("confirm prompts for removing a member and cancelling an invitation are translated (en)", async ({ authedPage: page }) => {
    const memberEmail = `e2e-remove-target-${Date.now()}@test.example`;
    const inviteeEmail = `e2e-pending-${Date.now()}@test.example`;
    const headers = { "Content-Type": "application/json" };

    // Second user joins the family so a "remove member" button exists
    // (own request context: signing in via page.request would replace the page's session cookie)
    const secondCtx = await playwrightRequest.newContext({ baseURL: test.info().project.use.baseURL });
    await secondCtx.get(`/api/auth/test-signin?email=${encodeURIComponent(memberEmail)}`);
    await page.request.post("/api/family/invite", { data: { email: memberEmail }, headers });
    // Pending invitation to an unknown address so a "cancel invitation" button exists
    await page.request.post("/api/family/invite", { data: { email: inviteeEmail }, headers });
    const sent = (await (await page.request.get("/api/family/invite/sent")).json()) as Array<{
      id: string;
      inviteeEmail: string | null;
    }>;
    const inv = sent.find((i) => i.inviteeEmail === memberEmail);
    expect(inv).toBeTruthy();
    await secondCtx.post("/api/family/invite/respond", {
      data: { invitationId: inv!.id, action: "accept" },
      headers,
    });
    await secondCtx.dispose();

    try {
      await page.goto("/en/settings");
      const german = ["Entfernen?", "Absagen?", "Ja", "Nein"];

      // Remove member prompt
      await page.getByRole("button", { name: "Remove", exact: true }).first().click();
      await expect(page.getByText("Remove?", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Yes", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "No", exact: true })).toBeVisible();
      for (const w of german) await expect(page.getByText(w, { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "No", exact: true }).click();

      // Cancel invitation prompt
      await page.getByRole("button", { name: "Cancel", exact: true }).first().click();
      await expect(page.getByText("Cancel?", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Yes", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "No", exact: true })).toBeVisible();
      for (const w of german) await expect(page.getByText(w, { exact: true })).toHaveCount(0);
    } finally {
      await page.request.delete(`/api/auth/test-cleanup?email=${encodeURIComponent(memberEmail)}`);
    }
  });
});
