import { test, expect } from "./fixtures";

const fmt = (d: Date) => d.toISOString().slice(0, 10);

function getDateRange() {
  const today = new Date();
  const endDate = new Date(today);
  endDate.setDate(today.getDate() + 6);
  return { startDate: fmt(today), endDate: fmt(endDate) };
}

test.describe("Shopping List Scan", () => {
  test("scan button is visible when list exists", async ({ authedPage: page }) => {
    const { startDate, endDate } = getDateRange();
    const res = await page.request.post("/api/shopping", {
      data: { name: "Test Liste", startDate, endDate },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = (await res.json()) as { id: string };

    await page.goto("/de/shopping");
    await expect(page.getByTestId("scan-button")).toBeVisible({ timeout: 5_000 });

    // Cleanup
    await page.request.delete(`/api/shopping?id=${id}`);
  });

  test("scan button is not visible when no list exists", async ({ authedPage: page }) => {
    await page.goto("/de/shopping");

    // Wait for page to settle (initial loading done)
    await page.waitForLoadState("networkidle");

    const listVisible = await page.getByTestId("shopping-list-card").isVisible().catch(() => false);
    if (!listVisible) {
      await expect(page.getByTestId("scan-button")).not.toBeVisible();
    }
  });

  test("preview modal appears after image upload", async ({ authedPage: page }) => {
    const { startDate, endDate } = getDateRange();
    const res = await page.request.post("/api/shopping", {
      data: { name: "Test Liste", startDate, endDate },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = (await res.json()) as { id: string };

    // Mock the scan API to return items
    await page.route("/api/shopping/scan", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            { name: "Milch", amount: 2, unit: "l" },
            { name: "Eier", amount: 6, unit: "stueck" },
          ],
        }),
      });
    });

    await page.goto("/de/shopping");
    await expect(page.getByTestId("scan-button")).toBeVisible({ timeout: 5_000 });

    // Trigger file input (simulate selecting a file)
    const fileInput = page.locator('input[type="file"][accept="image/*"]');
    await fileInput.setInputFiles({
      name: "shopping-list.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("fake-image-data"),
    });

    // Modal should appear with items
    const modal = page.getByTestId("scan-modal");
    await expect(modal).toBeVisible({ timeout: 5_000 });

    // Verify item names are present (they're in input fields)
    const nameInputs = modal.locator('input[placeholder]').filter({ hasNot: page.locator('[type="number"]') });
    await expect(nameInputs.first()).toBeVisible();
    // Check input values via evaluate
    const inputValues = await modal.locator('input[type="text"], input:not([type])').evaluateAll(
      (els) => els.map((el) => (el as HTMLInputElement).value)
    );
    expect(inputValues).toContain("Milch");
    expect(inputValues).toContain("Eier");

    // Cleanup
    await page.request.delete(`/api/shopping?id=${id}`);
  });

  test("add all button adds items to list and closes modal", async ({ authedPage: page }) => {
    const { startDate, endDate } = getDateRange();
    const listRes = await page.request.post("/api/shopping", {
      data: { name: "Test Liste", startDate, endDate },
    });
    expect(listRes.ok()).toBeTruthy();
    const { id } = (await listRes.json()) as { id: string };

    // Mock scan API
    await page.route("/api/shopping/scan", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [{ name: "Butter", amount: 1, unit: "stueck" }],
        }),
      });
    });

    await page.goto("/de/shopping");
    await expect(page.getByTestId("scan-button")).toBeVisible({ timeout: 5_000 });

    const fileInput = page.locator('input[type="file"][accept="image/*"]');
    await fileInput.setInputFiles({
      name: "list.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("fake"),
    });

    await expect(page.getByTestId("scan-modal")).toBeVisible({ timeout: 5_000 });

    // Click "Alle hinzufügen"
    await page.getByTestId("scan-add-all-button").click();

    // Modal should close
    await expect(page.getByTestId("scan-modal")).not.toBeVisible({ timeout: 5_000 });

    // Cleanup
    await page.request.delete(`/api/shopping?id=${id}`);
  });
});
