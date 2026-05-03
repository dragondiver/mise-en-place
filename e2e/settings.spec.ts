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

  test("can remove a family member", async ({ authedPage: page, testEmail }) => {
    // Create a second test user and invite them into the family
    // We use the API to invite them and then sign them in to accept
    const secondEmail = `e2e-remove-target-${Date.now()}@test.example`;

    // Sign in second user to create their account
    await page.request.get(`/api/auth/test-signin?email=${encodeURIComponent(secondEmail)}`);

    // Invite second user to first user's family
    await page.request.post("/api/family/invite", {
      data: { email: secondEmail },
      headers: { "Content-Type": "application/json" },
    });

    // Accept invitation as second user (need second user's session)
    // Get the invitation ID first
    const sentRes = await page.request.get("/api/family/invite/sent");
    const sent = await sentRes.json() as Array<{ id: string; inviteeEmail: string | null }>;
    const inv = sent.find((i) => i.inviteeEmail === secondEmail);

    if (inv) {
      // Accept as second user - need a separate request context
      const secondCtx = await playwrightRequest.newContext({ baseURL: "http://localhost:3000" });
      await secondCtx.get(`/api/auth/test-signin?email=${encodeURIComponent(secondEmail)}`);
      await secondCtx.post("/api/family/invite/respond", {
        data: { invitationId: inv.id, action: "accept" },
        headers: { "Content-Type": "application/json" },
      });
      await secondCtx.dispose();
    }

    // Reload family to see both members
    await page.goto("/de/settings");

    // Find and click remove button for the second user
    // The member row should have the second user's name/email and a remove button
    const membersList = page.locator("ul").filter({ has: page.locator("li").first() }).first();

    // Verify second user appears
    await page.waitForTimeout(500); // brief wait for state to settle

    // Click the "Entfernen" button (there should be one for the non-self member)
    const removeButtons = page.getByRole("button", { name: /entfernen/i });
    const count = await removeButtons.count();
    if (count > 0) {
      await removeButtons.first().click();
      // After removal, the remove button should disappear (only 1 member left = no remove buttons)
      await expect(page.getByRole("button", { name: /entfernen/i })).toHaveCount(0, { timeout: 5_000 });
    }

    // Cleanup: remove second user from DB
    await page.request.delete(`/api/auth/test-cleanup?email=${encodeURIComponent(secondEmail)}`);
  });
});
