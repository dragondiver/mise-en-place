import { test as base, type Page } from "@playwright/test";

function workerEmail(workerIndex: number) {
  return `e2e-worker-${workerIndex}@test.example`;
}

async function loginAs(page: Page, email: string) {
  await page.goto(`/api/auth/test-signin?email=${encodeURIComponent(email)}`);
  await page.waitForURL("/de", { timeout: 10_000 });
}

async function cleanupUser(page: Page, email: string) {
  const response = await page.request.delete(
    `/api/auth/test-cleanup?email=${encodeURIComponent(email)}`
  );
  if (!response.ok()) {
    console.warn(`Cleanup failed for ${email}: ${response.status()}`);
  }
}

export const test = base.extend<{ authedPage: Page; testEmail: string }>({
  testEmail: async ({}, use, testInfo) => {
    await use(workerEmail(testInfo.workerIndex));
  },

  authedPage: async ({ page, testEmail }, use) => {
    await loginAs(page, testEmail);
    await use(page);
    await cleanupUser(page, testEmail);
  },
});

export { expect } from "@playwright/test";
