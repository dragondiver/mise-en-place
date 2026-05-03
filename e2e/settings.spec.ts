import { test, expect } from "./fixtures";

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
});
