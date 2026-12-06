import { test, expect } from "@playwright/test";

test.describe("Login page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/de/login");
  });

  test("shows email input and request-code button", async ({ page }) => {
    await expect(page.getByRole("textbox", { name: /email/i })).toBeVisible();
    await expect(page.getByRole("button", { name: "Code anfordern" })).toBeVisible();
    await expect(page.getByText("Familienrezepte einfach verwalten")).toBeVisible();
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

test.describe("Login page error texts follow the locale", () => {
  const cases = [
    { locale: "de", status: 429, text: "Zu viele Anfragen. Bitte versuche es in einer Stunde erneut." },
    { locale: "de", status: 500, text: "Code konnte nicht gesendet werden. Bitte erneut versuchen." },
    { locale: "en", status: 429, text: "Too many requests. Please try again in an hour." },
    { locale: "en", status: 500, text: "The code could not be sent. Please try again." },
  ];

  for (const { locale, status, text } of cases) {
    test(`/${locale}: send-code ${status} shows the ${locale} text`, async ({ page }) => {
      await page.route("**/api/auth/send-code", (route) =>
        route.fulfill({ status, contentType: "application/json", body: "{}" }),
      );
      await page.goto(`/${locale}/login`);
      await page.getByRole("textbox", { name: /email/i }).fill("test@example.com");
      await page.locator("form button[type=submit]").click();
      await expect(page.getByText(text, { exact: true })).toBeVisible();
    });
  }

  test("/en: NotInvited shows the English text", async ({ page }) => {
    await page.goto("/en/login?error=NotInvited");
    await expect(
      page.getByText("This account has not been invited. Please contact an admin."),
    ).toBeVisible();
  });
});

test.describe("Login page texts follow the locale", () => {
  test("/en: shows the English button, subtitle and placeholder", async ({ page }) => {
    await page.goto("/en/login");
    await expect(page.getByRole("button", { name: "Request code" })).toBeVisible();
    await expect(page.getByText("Manage family recipes with ease")).toBeVisible();
    await expect(page.getByRole("textbox", { name: /email/i })).toHaveAttribute("placeholder", "you@example.com");
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Code anfordern" })).toHaveCount(0);
  });

  test("/en: code step shows English texts", async ({ page }) => {
    await page.route("**/api/auth/send-code", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: "{}" }),
    );
    await page.goto("/en/login");
    await page.getByRole("textbox", { name: /email/i }).fill("test@example.com");
    await page.locator("form button[type=submit]").click();
    await expect(page.getByText("Code sent to")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "6-digit code" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Resend code" })).toBeVisible();
    await expect(page.getByRole("button", { name: "← Different email" })).toBeVisible();
  });
});
