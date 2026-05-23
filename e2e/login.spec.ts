import { test, expect } from "@playwright/test";

test.describe("Login page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/de/login");
  });

  test("shows email input and request-code button", async ({ page }) => {
    await expect(page.getByRole("textbox", { name: /email/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /code anfordern/i })).toBeVisible();
  });

  test("shows Google sign-in button", async ({ page }) => {
    await expect(page.getByRole("button", { name: /google/i })).toBeVisible();
  });

  test("shows app name", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Mise en Place" })).toBeVisible();
  });

  test("email form accepts input", async ({ page }) => {
    const input = page.getByRole("textbox", { name: /email/i });
    await input.fill("test@example.com");
    await expect(input).toHaveValue("test@example.com");
  });
});
