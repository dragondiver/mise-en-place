import { test, expect } from "./fixtures";
test.use({ viewport: { width: 1280, height: 800 } });
const all = { caloriesPerServing: "523.60", proteinPerServing: "31.25", fatPerServing: "18.04", saturatedFatPerServing: "6.50", carbsPerServing: "60.00", sugarPerServing: "9.96", fiberPerServing: "7.30" };
const img = "data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='356' height='210'><rect width='356' height='210' fill='#c9a36b'/></svg>");
const zut = Array.from({ length: 36 }, (_, i) => ({ name: "Zutat Nummer " + (i + 1), amount: 100 + i, unit: "g" }));
const cases: [string, string, Record<string, unknown>, unknown[]][] = [
  ["a-alle", "Linsen-Dal mit Kokosmilch", all, zut.slice(0, 8)],
  ["b-kcal-eiweiss", "Linsen-Dal mit Kokosmilch", { caloriesPerServing: "400", proteinPerServing: "25" }, zut.slice(0, 8)],
  ["c-ohne", "Linsen-Dal mit Kokosmilch", {}, zut.slice(0, 8)],
  ["d-lang", "Schmorbraten vom Rind mit Rotweinsoße, Semmelknödeln und glasiertem Wurzelgemüse für die ganze Familie", all, zut],
];
for (const [name, title, werte, ingredients] of cases) {
  test(name, async ({ authedPage: page }) => {
    const res = await page.request.post("/api/recipes", { data: { title, servings: 4, tags: [], instructions: ["Kochen."], ingredients } });
    const id = ((await res.json()) as { id: string }).id;
    await page.route("**/api/recipes/" + id, async (route) => {
      const r = await route.fetch();
      await route.fulfill({ response: r, json: { ...(await r.json()), imageUrl: img, ...werte } });
    });
    await page.goto("/de/kd/recipes/" + id + "/overview?plan=3&servings=12");
    await expect(page.getByTestId("kd-portionen")).toHaveText("12", { timeout: 15000 });
    await page.screenshot({ path: "/private/tmp/claude-501/s/880568811064/scratchpad/mep321-" + name + ".png" });
    const m = await page.evaluate(() => {
      const l = document.querySelector("[class*=links]") as HTMLElement; const h = document.querySelector("[class*=herkunft]") as HTMLElement;
      return { linksClient: l.clientHeight, linksScroll: l.scrollHeight, herkunftBottom: Math.round(h.getBoundingClientRect().bottom) };
    });
    console.log("METRIK", name, JSON.stringify(m));
  });
}
