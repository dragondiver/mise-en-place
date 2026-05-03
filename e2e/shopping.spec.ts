import { test, expect } from "./fixtures";

test.describe("Shopping", () => {
  test("shopping page loads when authenticated", async ({ authedPage: page }) => {
    await page.goto("/de/shopping");
    await expect(page.getByRole("heading", { name: /einkauf/i })).toBeVisible();
  });

  test("can create a shopping list via API and see it", async ({ authedPage: page }) => {
    const today = new Date();
    const endDate = new Date(today);
    endDate.setDate(today.getDate() + 6);

    const fmt = (d: Date) => d.toISOString().slice(0, 10); // YYYY-MM-DD

    const res = await page.request.post("/api/shopping", {
      data: {
        name: "E2E Einkaufsliste",
        startDate: fmt(today),
        endDate: fmt(endDate),
      },
    });
    expect(res.ok()).toBeTruthy();
    const { id } = (await res.json()) as { id: string };

    await page.goto("/de/shopping");
    await expect(page.getByRole("heading", { name: /E2E Einkaufsliste/i })).toBeVisible({ timeout: 5_000 });

    const deleteRes = await page.request.delete(`/api/shopping?id=${id}`);
    expect(deleteRes.ok()).toBeTruthy();
  });
});
