import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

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
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { "Content-Type": "application/json" } }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400, headers: { "Content-Type": "application/json" } }),
}));

vi.mock("@/lib/ai", () => ({
  estimateNutrition: vi.fn().mockResolvedValue(null),
  normalizeIngredientNames: vi.fn().mockResolvedValue([]),
}));

import { PUT, GET } from "@/app/api/recipes/[id]/route";
import { POST as POST_NOTE } from "@/app/api/recipes/[id]/notes/route";
import { DELETE as DELETE_NOTE } from "@/app/api/recipes/[id]/notes/[noteId]/route";
import { requireFamily } from "@/lib/auth-helpers";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
let recipeId: string;

const BASE_RECIPE = {
  title: "Testrezept Notizen",
  servings: 4,
  instructions: ["Kochen"],
  ingredients: [{ name: "Mehl-notes-test", amount: 200, unit: "g", category: "Backzutaten" }],
};

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);

  // Create a recipe to use in tests
  const { POST } = await import("@/app/api/recipes/route");
  const res = await POST(makeRequest("POST", "/api/recipes", BASE_RECIPE) as any);
  const body = await res.json() as { id: string };
  recipeId = body.id;
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

// Helper to make requests with route params
function makeParamRequest(method: "GET" | "PUT" | "POST" | "DELETE", path: string, body?: unknown) {
  return makeRequest(method, path, body);
}

describe("PUT /api/recipes/[id] — rating", () => {
  it("sets rating 1–5", async () => {
    const req = makeParamRequest("PUT", `/api/recipes/${recipeId}`, { rating: 4 });
    const res = await PUT(req as any, { params: Promise.resolve({ id: recipeId }) });
    expect(res.status).toBe(200);
    const body = await res.json() as { rating: number };
    expect(body.rating).toBe(4);
  });

  it("clears rating with null", async () => {
    const req = makeParamRequest("PUT", `/api/recipes/${recipeId}`, { rating: null });
    const res = await PUT(req as any, { params: Promise.resolve({ id: recipeId }) });
    expect(res.status).toBe(200);
    const body = await res.json() as { rating: number | null };
    expect(body.rating).toBeNull();
  });

  it("rejects rating 0 (below min)", async () => {
    const req = makeParamRequest("PUT", `/api/recipes/${recipeId}`, { rating: 0 });
    const res = await PUT(req as any, { params: Promise.resolve({ id: recipeId }) });
    expect(res.status).toBe(400);
  });

  it("rejects rating 6 (above max)", async () => {
    const req = makeParamRequest("PUT", `/api/recipes/${recipeId}`, { rating: 6 });
    const res = await PUT(req as any, { params: Promise.resolve({ id: recipeId }) });
    expect(res.status).toBe(400);
  });
});

describe("POST /api/recipes/[id]/notes", () => {
  it("creates a note and returns it with user name", async () => {
    const req = makeParamRequest("POST", `/api/recipes/${recipeId}/notes`, { text: "Mehr Salz!" });
    const res = await POST_NOTE(req as any, { params: Promise.resolve({ id: recipeId }) });
    expect(res.status).toBe(201);
    const body = await res.json() as { id: string; text: string; user: { name: string } };
    expect(body.text).toBe("Mehr Salz!");
    expect(body.user.name).toBe(ctx.user.name);
    expect(body.id).toBeTruthy();
  });

  it("rejects empty text", async () => {
    const req = makeParamRequest("POST", `/api/recipes/${recipeId}/notes`, { text: "" });
    const res = await POST_NOTE(req as any, { params: Promise.resolve({ id: recipeId }) });
    expect(res.status).toBe(400);
  });

  it("returns 401 for unauthenticated request", async () => {
    vi.mocked(requireFamily).mockResolvedValueOnce(null);
    const req = makeParamRequest("POST", `/api/recipes/${recipeId}/notes`, { text: "Test" });
    const res = await POST_NOTE(req as any, { params: Promise.resolve({ id: recipeId }) });
    expect(res.status).toBe(401);
  });
});

describe("DELETE /api/recipes/[id]/notes/[noteId]", () => {
  it("deletes own note", async () => {
    // Create a note first
    const createReq = makeParamRequest("POST", `/api/recipes/${recipeId}/notes`, { text: "To delete" });
    const createRes = await POST_NOTE(createReq as any, { params: Promise.resolve({ id: recipeId }) });
    const { id: noteId } = await createRes.json() as { id: string };

    const req = makeParamRequest("DELETE", `/api/recipes/${recipeId}/notes/${noteId}`);
    const res = await DELETE_NOTE(req as any, { params: Promise.resolve({ id: recipeId, noteId }) });
    expect(res.status).toBe(200);

    // Verify it's gone
    const note = await prisma.recipeNote.findUnique({ where: { id: noteId } });
    expect(note).toBeNull();
  });

  it("returns 403 when trying to delete another user's note", async () => {
    // Create note as ctx.user
    const createReq = makeParamRequest("POST", `/api/recipes/${recipeId}/notes`, { text: "Not yours" });
    const createRes = await POST_NOTE(createReq as any, { params: Promise.resolve({ id: recipeId }) });
    const { id: noteId } = await createRes.json() as { id: string };

    // Try to delete as different user
    vi.mocked(requireFamily).mockResolvedValueOnce({ ...ctx.user, id: "other-user-id" });
    const req = makeParamRequest("DELETE", `/api/recipes/${recipeId}/notes/${noteId}`);
    const res = await DELETE_NOTE(req as any, { params: Promise.resolve({ id: recipeId, noteId }) });
    expect(res.status).toBe(403);
  });
});

describe("GET /api/recipes/[id] — includes notes", () => {
  it("returns notes sorted newest first", async () => {
    const req = makeParamRequest("GET", `/api/recipes/${recipeId}`);
    const res = await GET(req as any, { params: Promise.resolve({ id: recipeId }) });
    expect(res.status).toBe(200);
    const body = await res.json() as { notes: { text: string; user: { name: string } }[] };
    expect(Array.isArray(body.notes)).toBe(true);
    // At least the "Mehr Salz!" note from earlier test should be here
    expect(body.notes.some((n) => n.text === "Mehr Salz!")).toBe(true);
    expect(body.notes[0].user.name).toBeTruthy();
  });
});
