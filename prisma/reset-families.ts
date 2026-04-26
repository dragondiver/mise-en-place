import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({ connectionString: (process.env.DATABASE_PUBLIC_URL ?? process.env.DATABASE_URL)! });
const prisma = new PrismaClient({ adapter });

async function main() {
  const [shoppingLists, mealPlans, recipes, invitations, users, families] = await Promise.all([
    prisma.shoppingList.count(),
    prisma.mealPlan.count(),
    prisma.recipe.count(),
    prisma.invitation.count(),
    prisma.user.count({ where: { familyId: { not: null } } }),
    prisma.family.count(),
  ]);

  console.log("Wird gelöscht:");
  console.log(`  ${families} Familien`);
  console.log(`  ${recipes} Rezepte`);
  console.log(`  ${mealPlans} Mahlzeitenpläne`);
  console.log(`  ${shoppingLists} Einkaufslisten`);
  console.log(`  ${invitations} Einladungen`);
  console.log(`  ${users} User-Verknüpfungen`);

  await prisma.shoppingList.deleteMany();
  await prisma.mealPlan.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.user.updateMany({ where: { familyId: { not: null } }, data: { familyId: null } });
  await prisma.family.deleteMany();

  console.log("\nDone. Alle Familien und abhängige Daten gelöscht.");
}

main().finally(() => prisma.$disconnect());
