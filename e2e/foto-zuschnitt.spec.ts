import sharp from "sharp";
import { test, expect } from "./fixtures";

// Guards the crop step after a photo scan: dragging a handle has to change the
// selection, and the confirmed file has to contain exactly that selection.
// AI scan and upload are intercepted in the browser.

test("Foto-Zuschnitt: Griff ziehen ändert Auswahl und Ergebnisbild", async ({ authedPage: page }) => {
  await page.route("**/api/ai/scan", (route) =>
    route.fulfill({
      json: {
        title: "Zuschnitt-Test",
        servings: 2,
        ingredients: [],
        instructions: [],
        hasPhoto: true,
        photoRegion: { x: 20, y: 20, w: 50, h: 50 },
      },
    })
  );
  await page.route("**/api/upload", (route) =>
    route.fulfill({ json: { signedUrl: "/__e2e-r2", publicUrl: "/__e2e-r2" } })
  );
  await page.route("**/__e2e-r2", (route) => route.fulfill({ status: 200 }));

  // Playwright cannot read a Blob request body, so measure it inside the page.
  await page.addInitScript(() => {
    const w = window as unknown as { uploads: string[] };
    w.uploads = [];
    const original = window.fetch;
    window.fetch = async (input, init) => {
      if (init?.method === "PUT" && init.body instanceof File) {
        const bitmap = await createImageBitmap(init.body);
        w.uploads.push(`${init.body.name} ${bitmap.width}x${bitmap.height}`);
        bitmap.close();
      }
      return original(input, init);
    };
  });

  const photo = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
        <rect width="800" height="600" fill="#d9c7a3"/>
        <rect x="160" y="120" width="400" height="300" fill="#7a9a5b"/>
        <circle cx="360" cy="270" r="100" fill="#c2542d"/>
      </svg>`
    )
  )
    .png()
    .toBuffer();

  await page.goto("/de/recipes/scan");
  await page.locator('input[type="file"]').setInputFiles({
    name: "rezept.png",
    mimeType: "image/png",
    buffer: photo,
  });

  const image = page.locator(".ReactCrop img");
  const selection = page.locator(".ReactCrop__crop-selection");
  await expect(selection).toBeVisible();
  // Measuring before the image has loaded would give a wrong box.
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await image.scrollIntoViewIfNeeded();
  const imageBox = (await image.boundingBox())!;
  const before = (await selection.boundingBox())!;

  // Bottom right handle: +10 % of the image width, +20 % of its height.
  const handle = (await page.locator(".ReactCrop__drag-handle.ord-se").boundingBox())!;
  const startX = handle.x + handle.width / 2;
  const startY = handle.y + handle.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + imageBox.width * 0.1, startY + imageBox.height * 0.2, { steps: 5 });
  await page.mouse.up();

  const after = (await selection.boundingBox())!;
  expect(after.width - before.width).toBeCloseTo(imageBox.width * 0.1, -1);
  expect(after.height - before.height).toBeCloseTo(imageBox.height * 0.2, -1);

  await page.getByRole("button", { name: "Foto übernehmen" }).click();

  const cropped = () =>
    page.evaluate(() =>
      (window as unknown as { uploads: string[] }).uploads.find((u) => u.startsWith("recipe-photo.jpg"))
    );
  await expect.poll(cropped).toBeDefined();
  // 800x600 source: 400x300 initial selection plus 80x120 from the drag.
  const [width, height] = (await cropped())!.split(" ")[1].split("x").map(Number);
  expect(Math.abs(width - 480)).toBeLessThanOrEqual(4);
  expect(Math.abs(height - 420)).toBeLessThanOrEqual(4);
});
