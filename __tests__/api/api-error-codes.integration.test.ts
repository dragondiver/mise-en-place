/**
 * Fehlercodes der Web-Routen (#300): jede Route liefert Status und einen
 * sprachneutralen Code im Feld `error`, keinen Klartext und kein JSON-in-JSON.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set");
  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({ adapter, transactionOptions: { maxWait: 10000, timeout: 30000 } });
  return { prisma };
});

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  requireAuth: vi.fn(),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));

vi.mock("@/lib/ai", () => ({
  estimateNutrition: vi.fn().mockResolvedValue(null),
  normalizeIngredientNames: vi.fn().mockResolvedValue([]),
  generateRecipe: vi.fn().mockRejectedValue(new Error("Anthropic kaputt")),
  scanRecipeFromImage: vi.fn().mockRejectedValue(new Error("Anthropic kaputt")),
  extractShoppingItemsWithAI: vi.fn().mockRejectedValue(new Error("Anthropic kaputt")),
}));

vi.mock("@/lib/shopping", () => ({
  buildListItems: vi.fn().mockRejectedValue(new Error("Anthropic kaputt")),
  regenerateListItems: vi.fn().mockRejectedValue(new Error("Anthropic kaputt")),
  recategorizeListItems: vi.fn().mockResolvedValue(0),
}));

vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/r2", () => ({ getUploadUrl: vi.fn() }));
vi.mock("@/lib/recipes", async (orig) => ({
  ...(await orig<typeof import("@/lib/recipes")>()),
  findSimilarRecipes: vi.fn().mockResolvedValue(null),
}));

import { requireFamily, requireAuth } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { createTestPrisma, seedTestFamily, cleanupTestFamily, makeRequest, type TestContext } from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
let otherUserId: string;
let recipeId: string;
let listId: string;
const NIL = "00000000-0000-0000-0000-000000000000";
const idParams = (id: string) => ({ params: Promise.resolve({ id }) });

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  const body = (await res.json()) as { error: string };
  expect(body.error).toBe(code);
  return body as { error: string; fieldErrors?: Record<string, unknown> };
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
  vi.mocked(requireAuth).mockResolvedValue(ctx.user);

  const other = await prisma.user.create({
    data: { email: `other-${ctx.user.id}@test.example`, name: "Anderer", passwordHash: "x", familyId: ctx.familyId },
  });
  otherUserId = other.id;
  const recipe = await prisma.recipe.create({
    data: { title: "Fehlercode-Test", servings: 2, instructions: ["x"], familyId: ctx.familyId, createdById: ctx.user.id },
  });
  recipeId = recipe.id;
  const list = await prisma.shoppingList.create({
    data: { name: "L", startDate: new Date("2026-01-01"), endDate: new Date("2026-01-02"), familyId: ctx.familyId },
  });
  listId = list.id;
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

beforeEach(() => {
  vi.mocked(checkRateLimit).mockResolvedValue(true);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
  vi.mocked(requireAuth).mockResolvedValue(ctx.user);
});

describe("recipes/[id]", () => {
  it("GET und PUT auf unbekanntes Rezept: 404 not_found", async () => {
    const { GET, PUT } = await import("@/app/api/recipes/[id]/route");
    await expectError(await GET(makeRequest("GET", `/api/recipes/${NIL}`), idParams(NIL)), 404, "not_found");
    await expectError(await PUT(makeRequest("PUT", `/api/recipes/${NIL}`, { title: "Neu" }), idParams(NIL)), 404, "not_found");
  });

  it("PUT mit ungültiger Eingabe: 400 invalid_input mit fieldErrors statt JSON-Text", async () => {
    const { PUT } = await import("@/app/api/recipes/[id]/route");
    const body = await expectError(
      await PUT(makeRequest("PUT", `/api/recipes/${recipeId}`, { title: "" }), idParams(recipeId)),
      400,
      "invalid_input"
    );
    expect(body.fieldErrors).toHaveProperty("title");
  });

  it("notes: unbekanntes Rezept 404, ungültiger Text 400, fremde Notiz 403, unbekannte Notiz 404", async () => {
    const { POST } = await import("@/app/api/recipes/[id]/notes/route");
    const { DELETE } = await import("@/app/api/recipes/[id]/notes/[noteId]/route");
    await expectError(await POST(makeRequest("POST", "/n", { text: "x" }), idParams(NIL)), 404, "not_found");
    const body = await expectError(await POST(makeRequest("POST", "/n", { text: "" }), idParams(recipeId)), 400, "invalid_input");
    expect(body.fieldErrors).toHaveProperty("text");

    const note = await prisma.recipeNote.create({ data: { recipeId, userId: otherUserId, text: "fremd" } });
    const noteParams = (noteId: string) => ({ params: Promise.resolve({ id: recipeId, noteId }) });
    await expectError(await DELETE(makeRequest("DELETE", "/n"), noteParams(note.id)), 403, "forbidden");
    await expectError(await DELETE(makeRequest("DELETE", "/n"), noteParams(NIL)), 404, "not_found");
  });

  it("favorite und similar: unbekanntes Rezept 404 not_found", async () => {
    const fav = await import("@/app/api/recipes/[id]/favorite/route");
    const { GET } = await import("@/app/api/recipes/[id]/similar/route");
    await expectError(await fav.POST(makeRequest("POST", "/f"), idParams(NIL)), 404, "not_found");
    await expectError(await fav.DELETE(makeRequest("DELETE", "/f"), idParams(NIL)), 404, "not_found");
    await expectError(await GET(makeRequest("GET", "/s"), idParams(NIL)), 404, "not_found");
  });
});

describe("calendar", () => {
  it("GET ohne oder mit ungültigem Datum: 400 invalid_date", async () => {
    const { GET } = await import("@/app/api/calendar/route");
    await expectError(await GET(makeRequest("GET", "/api/calendar")), 400, "invalid_date");
    await expectError(await GET(makeRequest("GET", "/api/calendar", undefined, { start: "morgen", end: "übermorgen" })), 400, "invalid_date");
    await expectError(await GET(makeRequest("GET", "/api/calendar", undefined, { start: "2026-13-45", end: "2026-01-01" })), 400, "invalid_date");
  });

  it("POST, PATCH, DELETE: invalid_input und not_found", async () => {
    const { POST, PATCH, DELETE } = await import("@/app/api/calendar/route");
    const body = await expectError(await POST(makeRequest("POST", "/api/calendar", { date: "kaputt" })), 400, "invalid_input");
    expect(body.fieldErrors).toBeDefined();
    await expectError(
      await POST(makeRequest("POST", "/api/calendar", { date: "2026-01-01", mealType: "dinner", recipeId: NIL })),
      400,
      "not_found"
    );
    await expectError(await PATCH(makeRequest("PATCH", "/api/calendar", { id: "x" })), 400, "invalid_input");
    await expectError(await PATCH(makeRequest("PATCH", "/api/calendar", { id: NIL, servings: 2 })), 400, "not_found");
    await expectError(await DELETE(makeRequest("DELETE", "/api/calendar")), 400, "invalid_input");
  });
});

describe("shopping", () => {
  it("POST: ungültige Eingabe 400 invalid_input, KI-Fehler 502 ai_aggregation_failed", async () => {
    const { POST } = await import("@/app/api/shopping/route");
    const body = await expectError(await POST(makeRequest("POST", "/api/shopping", { startDate: "x", endDate: "y" })), 400, "invalid_input");
    expect(body.fieldErrors).toHaveProperty("startDate");
    await expectError(
      await POST(makeRequest("POST", "/api/shopping", { startDate: "2026-01-01", endDate: "2026-01-02" })),
      502,
      "ai_aggregation_failed"
    );
  });

  it("PATCH und DELETE: fehlende id 400 invalid_input, unbekannte Liste 400 not_found, KI-Fehler 502", async () => {
    const { PATCH, DELETE } = await import("@/app/api/shopping/route");
    await expectError(await PATCH(makeRequest("PATCH", "/api/shopping")), 400, "invalid_input");
    await expectError(await DELETE(makeRequest("DELETE", "/api/shopping")), 400, "invalid_input");
    await expectError(await PATCH(makeRequest("PATCH", "/api/shopping", undefined, { id: NIL })), 400, "not_found");
    await expectError(await DELETE(makeRequest("DELETE", "/api/shopping", undefined, { id: NIL })), 400, "not_found");
    await expectError(await PATCH(makeRequest("PATCH", "/api/shopping", undefined, { id: listId })), 502, "ai_aggregation_failed");
  });

  it("items: ungültige Eingabe, unbekannte Liste, unbekannter Artikel", async () => {
    const { PATCH, POST, DELETE } = await import("@/app/api/shopping/[id]/items/route");
    const body = await expectError(await PATCH(makeRequest("PATCH", "/i", { itemId: 5 }), idParams(listId)), 400, "invalid_input");
    expect(body.fieldErrors).toHaveProperty("itemId");
    await expectError(
      await PATCH(makeRequest("PATCH", "/i", { itemId: NIL, checked: true }), idParams(NIL)),
      404,
      "not_found"
    );
    await expectError(
      await PATCH(makeRequest("PATCH", "/i", { itemId: NIL, checked: true }), idParams(listId)),
      404,
      "not_found"
    );
    await expectError(await POST(makeRequest("POST", "/i", { ingredientName: "" }), idParams(listId)), 400, "invalid_input");
    await expectError(
      await POST(makeRequest("POST", "/i", { ingredientName: "Salz", amount: 1, unit: "g" }), idParams(NIL)),
      404,
      "not_found"
    );
    await expectError(await DELETE(makeRequest("DELETE", "/i"), idParams(listId)), 400, "invalid_input");
    await expectError(await DELETE(makeRequest("DELETE", "/i", undefined, { itemId: NIL }), idParams(NIL)), 404, "not_found");
    await expectError(await DELETE(makeRequest("DELETE", "/i", undefined, { itemId: NIL }), idParams(listId)), 404, "not_found");
  });

  it("scan: Rate-Limit 429, ungültige Eingabe 400, KI-Fehler 502 ohne Klartext der KI", async () => {
    const { POST } = await import("@/app/api/shopping/scan/route");
    vi.mocked(checkRateLimit).mockResolvedValueOnce(false);
    await expectError(await POST(makeRequest("POST", "/s", {})), 429, "rate_limited");
    await expectError(await POST(makeRequest("POST", "/s", { imageBase64: "" })), 400, "invalid_input");
    await expectError(
      await POST(makeRequest("POST", "/s", { imageBase64: "AAAA", mediaType: "image/png" })),
      502,
      "scan_failed"
    );
  });
});

describe("family", () => {
  it("GET ohne Familie: 404 not_found; PUT: invalid_input und no_valid_fields", async () => {
    const { GET, PUT } = await import("@/app/api/family/route");
    vi.mocked(requireFamily).mockResolvedValueOnce({ ...ctx.user, familyId: NIL });
    await expectError(await GET(), 404, "not_found");
    await expectError(await PUT(makeRequest("PUT", "/f", { name: "  " })), 400, "invalid_input");
    await expectError(await PUT(makeRequest("PUT", "/f", { categorySortOrder: "x" })), 400, "invalid_input");
    await expectError(await PUT(makeRequest("PUT", "/f", { shoppingStandards: [1] })), 400, "invalid_input");
    await expectError(await PUT(makeRequest("PUT", "/f", {})), 400, "no_valid_fields");
  });

  it("members: sich selbst entfernen 400, fremder Nutzer 403", async () => {
    const { DELETE } = await import("@/app/api/family/members/[id]/route");
    await expectError(await DELETE(makeRequest("DELETE", "/m"), idParams(ctx.user.id)), 400, "cannot_remove_self");
    await expectError(await DELETE(makeRequest("DELETE", "/m"), idParams(NIL)), 403, "not_in_family");
  });

  it("invite/respond und invite/[id]", async () => {
    const { POST } = await import("@/app/api/family/invite/respond/route");
    const { DELETE } = await import("@/app/api/family/invite/[id]/route");
    await expectError(await POST(makeRequest("POST", "/r", { invitationId: "x" })), 400, "invalid_input");
    await expectError(await POST(makeRequest("POST", "/r", { invitationId: NIL, action: "accept" })), 400, "invitation_not_found");
    await expectError(await DELETE(makeRequest("DELETE", "/i"), idParams(NIL)), 404, "not_found");
  });
});

describe("upload und KI", () => {
  it("upload: falscher Typ und falsche Größe", async () => {
    const { POST } = await import("@/app/api/upload/route");
    await expectError(await POST(makeRequest("POST", "/u", { contentType: "application/pdf", fileSize: 10 })), 400, "invalid_image_type");
    await expectError(await POST(makeRequest("POST", "/u", { contentType: "image/png", fileSize: 0 })), 400, "invalid_file_size");
  });

  it("ai/generate: Rate-Limit 429, KI-Fehler 500 generate_failed", async () => {
    const { POST } = await import("@/app/api/ai/generate/route");
    vi.mocked(checkRateLimit).mockResolvedValueOnce(false);
    await expectError(await POST(makeRequest("POST", "/g", {})), 429, "rate_limited");
    await expectError(await POST(makeRequest("POST", "/g", {})), 500, "generate_failed");
  });

  it("ai/scan: Rate-Limit, ungültige Eingabe, Typ, Größe, Verarbeitungsfehler", async () => {
    const { POST } = await import("@/app/api/ai/scan/route");
    vi.mocked(checkRateLimit).mockResolvedValueOnce(false);
    await expectError(await POST(makeRequest("POST", "/s", {})), 429, "rate_limited");
    await expectError(await POST(makeRequest("POST", "/s", {})), 400, "invalid_input");
    await expectError(await POST(makeRequest("POST", "/s", { image: "AAAA", mediaType: "image/gif" })), 400, "invalid_image_type");
    await expectError(
      await POST(makeRequest("POST", "/s", { image: "A".repeat(7_000_001), mediaType: "image/png" })),
      400,
      "image_too_large"
    );
    await expectError(await POST(makeRequest("POST", "/s", { image: "AAAA", mediaType: "image/png" })), 500, "scan_failed");
  });
});
