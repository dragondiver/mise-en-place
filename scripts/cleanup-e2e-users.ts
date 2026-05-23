// Cleanup leftover Playwright E2E test users from a database.
//
// Matches users with email starting `e2e-worker-`, `e2e-remove-target-`,
// or ending `@test.example`. The `authedPage` fixture in e2e/fixtures.ts
// normally cleans these up in teardown — this script handles cases where
// a run was aborted before teardown ran.
//
// Usage (prod via Railway):
//   railway run --service Postgres sh -c \
//     'DATABASE_URL="$DATABASE_PUBLIC_URL" npx tsx scripts/cleanup-e2e-users.ts'
//   add --apply to actually delete (default is dry-run).
//
// Usage (local): npx tsx scripts/cleanup-e2e-users.ts [--apply]
//
// Mirrors the deletion logic in src/app/api/auth/test-cleanup/route.ts.

import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function cleanupUser(email: string) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, familyId: true },
  });
  if (!user) return { email, skipped: true };

  const familyId = user.familyId;
  if (familyId) {
    const recipes = await prisma.recipe.findMany({ where: { familyId }, select: { id: true } });
    const recipeIds = recipes.map((r) => r.id);
    if (recipeIds.length > 0) {
      await prisma.recipeTag.deleteMany({ where: { recipeId: { in: recipeIds } } });
      await prisma.recipeIngredient.deleteMany({ where: { recipeId: { in: recipeIds } } });
      await prisma.userFavorite.deleteMany({ where: { recipeId: { in: recipeIds } } });
      await prisma.mealPlan.deleteMany({ where: { recipeId: { in: recipeIds } } });
      await prisma.recipe.deleteMany({ where: { familyId } });
    }
    await prisma.shoppingList.deleteMany({ where: { familyId } });
    await prisma.mealPlan.deleteMany({ where: { familyId } });
    await prisma.invitation.deleteMany({ where: { familyId } });
  }

  await prisma.account.deleteMany({ where: { userId: user.id } });
  await prisma.user.delete({ where: { id: user.id } });

  if (familyId) {
    const remaining = await prisma.user.count({ where: { familyId } });
    if (remaining === 0) await prisma.family.delete({ where: { id: familyId } });
  }
  return { email, deleted: true };
}

async function main() {
  const users = await prisma.user.findMany({
    where: {
      OR: [
        { email: { startsWith: "e2e-worker-" } },
        { email: { startsWith: "e2e-remove-target-" } },
        { email: { endsWith: "@test.example" } },
      ],
    },
    select: { email: true },
  });

  console.log(`Found ${users.length} e2e users:`);
  users.forEach((u) => console.log(`  - ${u.email}`));

  if (process.argv.includes("--apply")) {
    console.log("\nDeleting...");
    for (const u of users) {
      const res = await cleanupUser(u.email);
      console.log(`  ${JSON.stringify(res)}`);
    }
  } else {
    console.log("\nDry run. Pass --apply to delete.");
  }
}

main().finally(() => prisma.$disconnect());
