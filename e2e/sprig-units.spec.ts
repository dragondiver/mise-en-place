import { test, expect } from "./fixtures";

// #425: the recipe page says "4 Zweige" and "1 Zweig".
test("the recipe page shows sprigs with the right plural", async ({ authedPage }) => {
  const res = await authedPage.request.post("/api/recipes", {
    data: {
      title: "Zweige-Test",
      servings: 4,
      instructions: ["Kochen."],
      ingredients: [
        { name: "Thymian", amount: 4, unit: "zweig" },
        { name: "Rosmarin", amount: 1, unit: "zweig" },
      ],
    },
  });
  expect(res.status()).toBe(201);
  const { id } = await res.json();

  await authedPage.goto(`/de/recipes/${id}`);
  const rows = authedPage.getByRole("listitem");
  await expect(rows.filter({ hasText: "Thymian" })).toHaveText(/^4\s*Zweige\s*Thymian$/);
  await expect(rows.filter({ hasText: "Rosmarin" })).toHaveText(/^1\s*Zweig\s*Rosmarin$/);
});
