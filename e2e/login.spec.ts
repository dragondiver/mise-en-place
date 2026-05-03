import { test, expect } from "@playwright/test";

test.describe("Login page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/de/login");
  });

  test("shows magic link email input", async ({ page }) => {
    await expect(page.getByRole("textbox", { name: /email/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /magic link/i })).toBeVisible();
  });

  test("shows Google sign-in button", async ({ page }) => {
    await expect(page.getByRole("button", { name: /google/i })).toBeVisible();
  });

  test("shows app name", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Mise en Place" })).toBeVisible();
  });

  test("magic link form accepts email input", async ({ page }) => {
    const input = page.getByRole("textbox", { name: /email/i });
    await input.fill("test@example.com");
    await expect(input).toHaveValue("test@example.com");
  });
});
