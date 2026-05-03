import { test, expect } from "./fixtures";

test.describe("Settings", () => {
  test("shows profile section with email", async ({ authedPage: page, testEmail }) => {
    await page.goto("/de/settings");
    await expect(page.getByText(testEmail)).toBeVisible();
  });

  test("shows family section", async ({ authedPage: page }) => {
    await page.goto("/de/settings");
    await expect(page.getByRole("heading", { name: /familie/i })).toBeVisible();
  });

  test("invite form is present", async ({ authedPage: page }) => {
    await page.goto("/de/settings");
    await expect(page.locator('input[type="email"]').last()).toBeVisible();
    await expect(page.getByRole("button", { name: /einladen/i })).toBeVisible();
  });

  test("invite with unknown email shows success", async ({ authedPage: page }) => {
    await page.goto("/de/settings");
    const unique = `notexist-${Date.now()}@test.example`;
    await page.locator('input[type="email"]').last().fill(unique);
    await page.getByRole("button", { name: /einladen/i }).click();
    await expect(page.getByText(/einladung gesendet/i)).toBeVisible({ timeout: 8_000 });
  });
});
