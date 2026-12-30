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

  test("ticked items leave the list and can be shown again", async ({ authedPage: page }) => {
    const today = new Date().toISOString().slice(0, 10);
    const res = await page.request.post("/api/shopping", {
      data: { name: "E2E Eingekauft", startDate: today, endDate: today },
    });
    const { id } = (await res.json()) as { id: string };
    for (const ingredientName of ["E2E-Milch", "E2E-Brot"]) {
      const added = await page.request.post(`/api/shopping/${id}/items`, {
        data: { ingredientName, amount: 2, unit: "packung" },
      });
      expect(added.ok()).toBeTruthy();
    }

    await page.goto("/de/shopping");
    const milk = page.getByRole("checkbox", { name: /E2E-Milch/ });
    await expect(milk).toBeVisible();
    await expect(page.getByRole("button", { name: /Eingekauftes/ })).toHaveCount(0);

    const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok());
    await milk.click();
    await saved;
    await expect(milk).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: /E2E-Brot/ })).toBeVisible();
    await expect(page.getByText("1/2")).toBeVisible();

    // Still hidden after a reload, one tap away.
    await page.reload();
    await expect(page.getByRole("checkbox", { name: /E2E-Brot/ })).toBeVisible();
    await expect(milk).toHaveCount(0);
    await page.getByRole("button", { name: /Eingekauftes einblenden/ }).click();
    await expect(milk).toBeChecked();

    // Taking the tick back returns it to the open items.
    await milk.click();
    await expect(milk).not.toBeChecked();
    await expect(page.getByRole("button", { name: /Eingekauftes/ })).toHaveCount(0);

    expect((await page.request.delete(`/api/shopping?id=${id}`)).ok()).toBeTruthy();
  });
});
