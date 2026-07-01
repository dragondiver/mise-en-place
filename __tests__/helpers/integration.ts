/**
 * Integration test helpers: creates isolated test data and cleans up after tests.
 * Each test run gets its own Family + User so parallel runs don't collide.
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import type { NextRequest } from "next/server";

export function createTestPrisma(): PrismaClient {
  // Allow TEST_DATABASE_URL to point at a dedicated test DB / Railway test environment
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("Neither TEST_DATABASE_URL nor DATABASE_URL set — cannot run integration tests");
  const adapter = new PrismaPg({ connectionString: url });
  return new PrismaClient({ adapter });
}

export type TestContext = {
  familyId: string;
  user: {
    id: string;
    email: string;
    name: string;
    familyId: string;
    locale: string;
    role: string;
  };
};

/** Creates a fresh family + user. Each call gets unique data (random suffix). */
export async function seedTestFamily(prisma: PrismaClient): Promise<TestContext> {
  const suffix = Math.random().toString(36).slice(2, 8);

  const family = await prisma.family.create({
    data: { name: `Integrationstest-Familie-${suffix}` },
  });

  const user = await prisma.user.create({
    data: {
      email: `inttest-${suffix}@test.example`,
      name: "Test Koch",
      passwordHash: "not-used-in-tests",
      familyId: family.id,
    },
  });

  return {
    familyId: family.id,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      familyId: family.id,
      locale: "de",
      role: "user",
    },
  };
}

/**
 * Deletes the test family and all its data in FK-safe order.
 *
 * Deletion order matters because of RESTRICT foreign keys:
 *   RecipeTag, RecipeIngredient, UserFavorite, MealPlan  (reference Recipe)
 *   Recipe  (references User via createdById — RESTRICT, not CASCADE)
 *   User    (references Family)
 *   Family
 *
 * ShoppingItem → ShoppingList cascades automatically
 * once ShoppingList rows are deleted.
 */
export async function cleanupTestFamily(prisma: PrismaClient, familyId: string): Promise<void> {
  // 1. Get all recipe IDs for this family
  const recipes = await prisma.recipe.findMany({
    where: { familyId },
    select: { id: true },
  });
  const recipeIds = recipes.map((r) => r.id);

  if (recipeIds.length > 0) {
    // 2. Delete join tables and child records of recipes
    await prisma.recipeTag.deleteMany({ where: { recipeId: { in: recipeIds } } });
    await prisma.recipeIngredient.deleteMany({ where: { recipeId: { in: recipeIds } } });
    await prisma.userFavorite.deleteMany({ where: { recipeId: { in: recipeIds } } });
    await prisma.mealPlan.deleteMany({ where: { recipeId: { in: recipeIds } } });
    await prisma.recipeNote.deleteMany({ where: { recipeId: { in: recipeIds } } });
    // 3. Now recipes themselves can be deleted (User FK is RESTRICT)
    await prisma.recipe.deleteMany({ where: { familyId } });
  }

  // 4. Delete remaining family-scoped data
  await prisma.shoppingList.deleteMany({ where: { familyId } });
  await prisma.mealPlan.deleteMany({ where: { familyId } });

  // 5. Users, then family
  await prisma.user.deleteMany({ where: { familyId } });
  await prisma.family.delete({ where: { id: familyId } });
}

/**
 * Builds a NextRequest for a route handler, no real HTTP needed. Route
 * handlers in these tests only touch the standard Request surface
 * (json(), headers, url), which a plain Request satisfies at runtime —
 * the cast just lets callers pass the result straight to handlers typed
 * for NextRequest.
 */
export function makeRequest(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  searchParams?: Record<string, string>
): NextRequest {
  const url = new URL(`http://localhost${path}`);
  if (searchParams) {
    for (const [k, v] of Object.entries(searchParams)) url.searchParams.set(k, v);
  }
  return new Request(url.toString(), {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  }) as unknown as NextRequest;
}
